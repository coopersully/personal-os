import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The widgets' buttons are Swift, which this host cannot run, so this check reads their sources.
const widgets = join(__dirname, "../../../targets/widgets");
const sources = [widgets, join(widgets, "_shared")]
  .flatMap((dir) =>
    readdirSync(dir)
      .filter((file) => file.endsWith(".swift"))
      .map((file) => readFileSync(join(dir, file), "utf8")),
  )
  .join("\n");

describe("iPhone widget buttons", () => {
  it("ask to unlock first, because a locked iPhone cannot read the session they need", () => {
    const pressed = new Set(
      [...sources.matchAll(/Button\(\s*intent:\s*(\w+)/g)].map((match) => match[1] as string),
    );
    expect(pressed.size).toBeGreaterThan(5);
    const silentWhenLocked = [...pressed].filter((intent) => {
      const body = sources.split(new RegExp(`struct ${intent}: \\w*Intent\\b`))[1] ?? "";
      return !body
        .slice(0, body.indexOf("func perform()"))
        .includes("authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication");
    });
    expect(silentWhenLocked).toEqual([]);
  });
});
