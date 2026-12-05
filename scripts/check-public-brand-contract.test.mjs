import assert from "node:assert/strict";
import test from "node:test";
import { brandViolations, formerName } from "./check-public-brand-contract.mjs";

test("rejects former names in source, paths, and built product output", () => {
  const upper = formerName.toUpperCase();
  const pascal = formerName[0].toUpperCase() + formerName.slice(1);
  assert.equal(brandViolations("deploy/start.sh", `export ${upper}_HOME=/tmp`).length, 1);
  assert.equal(brandViolations("Desktop.swift", `let update${pascal}Session = false`).length, 1);
  assert.equal(brandViolations(`docs/${formerName}-setup.md`, "").length, 1);
  assert.equal(
    brandViolations("apps/web/dist/index.html", `<title>${pascal}</title>`, { build: true }).length,
    1,
  );
  assert.deepEqual(brandViolations("docs/guide.md", "Pilot planning uses nohmi."), []);
});

test("transition exceptions are scoped to the owning file and exact identifier", () => {
  const previousPetPosition = `${formerName}.pet.position`;
  const literal = JSON.stringify(previousPetPosition);
  const owningFile = "apps/desktop/macos/Sources/PersonalOsNative/PetPlacement.swift";
  assert.deepEqual(brandViolations(owningFile, literal), []);
  assert.equal(brandViolations("apps/api/dist/main.js", literal, { build: true }).length, 1);
  assert.equal(brandViolations(owningFile, literal, { strict: true }).length, 1);
  assert.equal(brandViolations("apps/api/src/other.ts", literal).length, 1);
  assert.equal(brandViolations(owningFile, `${formerName}/another-identifier`).length, 1);
  assert.equal(
    brandViolations(owningFile, JSON.stringify(`prefix/${previousPetPosition}`)).length,
    1,
  );
  for (const suffix of ["/invented", "?new", "#fragment", "%2Fnew", "@new", "~new"]) {
    const extendedLiteral = JSON.stringify(previousPetPosition + suffix);
    assert.equal(brandViolations(owningFile, extendedLiteral).length, 1);
    assert.equal(
      brandViolations("apps/api/dist/main.js", extendedLiteral, { build: true }).length,
      1,
    );
  }
  assert.equal(brandViolations(owningFile, [literal, literal].join("\n")).length, 1);
  assert.equal(
    brandViolations(
      "apps/desktop/macos/Sources/PersonalOsNative/PetPlacement.swift",
      JSON.stringify(`${formerName}.pet.position.extra`),
    ).length,
    1,
  );
  assert.equal(brandViolations("apps/web/dist/assets/app.js", literal, { build: true }).length, 1);
});
