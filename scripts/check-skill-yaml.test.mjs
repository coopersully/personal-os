import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "yaml";
import { validateSkillYaml } from "./check-public-agent-skills.mjs";

test("malformed YAML and missing fields fail without echoing private content", () => {
  const source = "---\nname: demo\n---\n";
  const validate = (s, m) => validateSkillYaml("demo", s, m, parse);
  assert.deepEqual(
    validate(
      source,
      "interface: {display_name: Demo, short_description: Text, default_prompt: Prompt}",
    ),
    [],
  );
  assert.match(
    validate(source, "interface: {display_name: Demo, short_description: Text}").join(),
    /default_prompt/,
  );
  for (const errors of [
    validate(source, "interface: [private"),
    validate("---\nname: [private\n---\n", "{}"),
  ]) {
    assert.match(errors.join(), /invalid YAML/);
    assert.doesNotMatch(errors.join(), /private/);
  }
});
