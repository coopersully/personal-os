import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PUBLIC_SKILLS, validatePublicAgentSkills } from "./check-public-agent-skills.mjs";

const requiredContracts = {
  "linear-work-sync": ["explicit user authority", "Search in confidence order"],
  "personal-os-qa": ["browser automation", "fixture"],
  "pr-shepherd": ["at most one planned action", "Never force-push without explicit authorization"],
};

async function withFixture(arrange) {
  const root = await mkdtemp(path.join(os.tmpdir(), "personal-os-public-skills-"));
  try {
    for (const skill of PUBLIC_SKILLS) {
      const skillDir = path.join(root, ".agents", "skills", skill);
      await mkdir(path.join(skillDir, "agents"), { recursive: true });
      const contracts = (requiredContracts[skill] ?? []).join("\n");
      await writeFile(
        path.join(skillDir, "SKILL.md"),
        `---\nname: ${skill}\ndescription: Use this nohmi workflow.\n---\n\n# ${skill}\n${contracts}\n`,
      );
      await writeFile(
        path.join(skillDir, "agents", "openai.yaml"),
        'interface:\n  display_name: "nohmi Workflow"\n  short_description: "A public workflow."\n  default_prompt: "Use this workflow."\n',
      );
    }
    await arrange(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

await withFixture(async (root) => {
  assert.deepEqual(await validatePublicAgentSkills(root), []);
});

await withFixture(async (root) => {
  await rm(path.join(root, ".agents", "skills", "review-pr", "SKILL.md"));
  assert.match(
    (await validatePublicAgentSkills(root)).join("\n"),
    /Missing public skill: review-pr/,
  );
});

await withFixture(async (root) => {
  const privateDir = path.join(root, ".agents", "skills", "maintainer-workflow");
  await mkdir(privateDir, { recursive: true });
  await writeFile(path.join(privateDir, "SKILL.md"), "# private\n");
  const nestedReference = path.join(
    root,
    ".agents",
    "skills",
    "catchup",
    "references",
    "example.md",
  );
  await mkdir(path.dirname(nestedReference), { recursive: true });
  await writeFile(nestedReference, "Use cooper/example.\n");
  const errors = (await validatePublicAgentSkills(root)).join("\n");
  assert.match(errors, /Unapproved skill directory must not be published: maintainer-workflow/);
  assert.match(errors, /references a personal branch prefix in references\/example\.md/);
});

await withFixture(async (root) => {
  const catchup = path.join(root, ".agents", "skills", "catchup", "SKILL.md");
  await writeFile(catchup, '---\nname: catchup\ndescription: "unclosed\n---\n\n# catchup\n');
  const errors = (await validatePublicAgentSkills(root)).join("\n");
  assert.match(errors, /Invalid YAML in catchup\/SKILL\.md frontmatter/);
});

await withFixture(async (root) => {
  const metadata = path.join(root, ".agents", "skills", "catchup", "agents", "openai.yaml");
  await writeFile(
    metadata,
    'interface:\n  display_name: "nohmi\n  short_description: "A public workflow."\n  default_prompt: "Use this workflow."\n',
  );
  const errors = (await validatePublicAgentSkills(root)).join("\n");
  assert.match(errors, /Invalid YAML in catchup\/agents\/openai\.yaml/);
});

console.log("Public agent skills validator tests passed.");
