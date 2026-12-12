import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { classifyGitChanges, expectedJobs } from "../.github/scripts/ci-scope.mjs";
import { SKILLS, validateSkills } from "./check-public-agent-skills.mjs";

function fixture(t) {
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete process.env[key];
  const root = mkdtempSync(path.join(tmpdir(), "skills-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1" },
      },
    ).trim();
  git("init", "-q");
  const dir = path.join(root, ".agents/skills");
  function write(file, text) {
    const target = path.join(dir, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  for (const skill of SKILLS) {
    write(`${skill}/SKILL.md`, `---\nname: ${skill}\ndescription: Example\n---\n`);
    write(
      `${skill}/agents/openai.yaml`,
      "interface:\n  display_name: Test\n  short_description: Test\n  default_prompt: Example\n",
    );
  }
  function commit() {
    git("add", "-f", ".");
    git("commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  }
  return { dir, root, write, commit };
}

test("prose-only changes still get repository checks and fail on local paths", (t) => {
  const { write, root, commit } = fixture(t);
  const base = commit();
  assert.deepEqual(validateSkills(root), []);
  write("create-pr/SKILL.md", "/Users/example/private");
  write("review-pr/references/example.md", "/home/example/private");
  const head = commit();
  assert.deepEqual(expectedJobs(classifyGitChanges(base, head, { root })), [
    "changes",
    "repository",
  ]);
  const errors = validateSkills(root);
  assert.equal(errors.length, 2);
  assert.match(errors.join("\n"), /create-pr\/SKILL.md:1/);
  assert.match(errors.join("\n"), /review-pr\/references\/example.md:1/);
  assert.doesNotMatch(errors.join("\n"), /example\/private/);
});

test("scan nested files and metadata across the entire manifest", (t) => {
  const { root, write } = fixture(t);
  for (const skill of SKILLS) write(`${skill}/references/deep/example.md`, "cooper/example");
  write("catchup/agents/openai.yaml", String.raw`C:\Users\example\private`);
  write("shadcn/assets/example.txt", ".codex/worktrees/example");
  write("unknown/SKILL.md", "unexpected");
  const errors = validateSkills(root);
  assert.equal(errors.length, SKILLS.length + 3);
  assert.match(errors.join("\n"), /Unapproved skill entry/);
});

test("reject missing metadata and symlinks without reading their targets", (t) => {
  const { root, dir } = fixture(t);
  rmSync(path.join(dir, "catchup/agents/openai.yaml"));
  assert.match(validateSkills(root).join("\n"), /catchup: expected/);
  symlinkSync("missing", path.join(dir, "catchup/link"));
  assert.throws(() => validateSkills(root), /Unsupported skill entry/);
});

test("unstaged deletions skip optional files but still report both required files", (t) => {
  const { dir, root, write, commit } = fixture(t);
  const reference = "catchup/references/guide.md";
  write(reference, "Optional guide");
  commit();
  rmSync(path.join(dir, reference));
  assert.deepEqual(validateSkills(root), []);

  rmSync(path.join(dir, "catchup/SKILL.md"));
  rmSync(path.join(dir, "review-pr/agents/openai.yaml"));
  assert.deepEqual(validateSkills(root), [
    "catchup: expected SKILL.md and agents/openai.yaml",
    "review-pr: expected SKILL.md and agents/openai.yaml",
  ]);
});
