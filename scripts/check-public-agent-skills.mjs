import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Adding or removing a workflow requires explicit review of its public contents.
export const SKILLS = [
  "bugs",
  "catchup",
  "create-pr",
  "deep-review",
  "handoff",
  "linear-context",
  "linear-janitor",
  "linear-work-sync",
  "my-tasks",
  "nohmi-agent-chat",
  "nohmi-brainstorm",
  "nohmi-feature-design",
  "nohmi-memory",
  "nohmi-project-manager",
  "nohmi-rituals",
  "oversight",
  "personal-os-architecture",
  "personal-os-database",
  "personal-os-deploy-status",
  "personal-os-frontend",
  "personal-os-knowledge-base",
  "personal-os-mcp",
  "personal-os-qa",
  "personal-os-testing",
  "personal-os-workspace-stewardship",
  "pr-briefing",
  "pr-shepherd",
  "resolve-pr-comments",
  "review-pr",
  "shadcn",
  "ship-it",
  "sprint",
];

// Exact file + line fingerprints preserve the established branch convention
// and two deployment command paths without exempting the surrounding files.
const existingReferences = new Set([
  // create-pr/SKILL.md
  "35d0dfa0a110660d207ca81ebb6fa0e4999321f4928f5b7b61bf351bf0182715",
  // create-pr/SKILL.md
  "ce0de3d3f73407ad22500261ac5f4e87c0a772d7e352e7920312a538368c63b4",
  // create-pr/SKILL.md
  "f9e241917fbd3cc93c417d8cf7f186983de15dccc88213225d36a3dddefc4c95",
  // linear-context/references/workspace-conventions.md
  "612f797ac9d15c7d7ee6e8d02863f0d24a04311caad1b90ab0026ed4d0f2a982",
  // personal-os-deploy-status/references/deployment-runbook.md
  "51fece4db3dc521c78a886802e7490c6b713b39fa070fb0e8d05532b77ef8508",
  // personal-os-deploy-status/references/deployment-runbook.md
  "67fb5c35be44cfb78ff630a4313f97043b840b5eedd52c28ba19ec957267f34c",
  // personal-os-deploy-status/scripts/check_deploy_status.py
  "6fd17f000ca5091a685a524938ffbdc3d2a8358524b25a3375d3baeb10ae9040",
  // personal-os-deploy-status/scripts/check_deploy_status.py
  "35de50caa81ace5d35b2c978b9e42af68b48c9cb25955a8b1f6f91749c045c19",
]);

const restricted = /\/(?:users|home)\/|\.codex\/worktrees\/|\bcooper\//i;

export function validateSkills(root, parseYaml) {
  const errors = [];
  const skills = path.join(root, ".agents/skills");
  if (lstatSync(path.join(root, ".agents")).isSymbolicLink() || lstatSync(skills).isSymbolicLink())
    throw new Error("Expected repository skill directories");
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."],
    { cwd: skills, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  const texts = new Map();
  scan: for (const file of files) {
    const [skill] = file.split("/");
    if (!SKILLS.includes(skill)) {
      errors.push(`Unapproved skill entry: ${file}`);
      continue;
    }
    let target = skills;
    for (const part of file.split("/")) {
      target = path.join(target, part);
      // Git still lists unstaged deletions. Required files are checked below.
      const stat = lstatSync(target, { throwIfNoEntry: false });
      if (!stat) continue scan;
      if (stat.isSymbolicLink() || !(stat.isDirectory() || stat.isFile())) {
        throw new Error(`Unsupported skill entry: ${file}`);
      }
    }
    if (!lstatSync(target).isFile()) throw new Error(`Expected a skill file: ${file}`);
    const bytes = readFileSync(target);
    // Check ASCII references in binary assets too.
    const text = bytes.toString("utf8");
    if (file === `${skill}/SKILL.md` || file === `${skill}/agents/openai.yaml`)
      texts.set(file, text);
    for (const [index, line] of text.split(/\r?\n/).entries()) {
      if (!restricted.test(line.replaceAll("\\", "/").replace(/\/{2,}/g, "/"))) continue;
      const fingerprint = createHash("sha256").update(`${file}\0${line}`).digest("hex");
      if (!existingReferences.has(fingerprint))
        errors.push(`${file}:${index + 1}: machine path or personal branch prefix`);
    }
  }

  for (const skill of SKILLS) {
    const source = texts.get(`${skill}/SKILL.md`);
    const metadata = texts.get(`${skill}/agents/openai.yaml`);
    if (!source || !metadata) {
      errors.push(`${skill}: expected SKILL.md and agents/openai.yaml`);
      continue;
    }
    if (!parseYaml) continue;
    errors.push(...validateSkillYaml(skill, source, metadata, parseYaml));
  }
  return errors;
}

export function validateSkillYaml(skill, source, metadata, parseYaml) {
  const errors = [];
  try {
    const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
    if (!header || parseYaml(header[1])?.name !== skill)
      errors.push(`${skill}: invalid frontmatter name`);
    const info = parseYaml(metadata)?.interface;
    const fields = ["display_name", "short_description"];
    if (skill !== "shadcn") fields.push("default_prompt");
    for (const field of fields) {
      if (typeof info?.[field] !== "string" || !info[field].trim())
        errors.push(`${skill}: missing ${field}`);
    }
  } catch {
    errors.push(`${skill}: invalid YAML in frontmatter or agent metadata`);
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const parseYaml = process.argv.includes("--yaml") ? (await import("yaml")).parse : undefined;
  const errors = validateSkills(root, parseYaml);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else
    console.log(`Checked ${SKILLS.length} repository skills${parseYaml ? " including YAML" : ""}.`);
}
