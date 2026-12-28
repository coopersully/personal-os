import assert from "node:assert/strict";
import test from "node:test";
import { brandViolations, formerName } from "./check-public-brand-contract.mjs";

test("keeps transactional emails on brand and on the current domain", () => {
  const file = "apps/api/src/auth/transactional-email.ts";
  for (const text of ["Personal OS", "Nohmi", "NOHMI", "https://nohmi.coopersully.me/"]) {
    assert.equal(brandViolations(file, text).length, 1);
  }
  assert.deepEqual(brandViolations(file, "https://app.nohmi.xyz/"), []);
});

test("rejects former names in source, paths, and built product output", () => {
  const upper = formerName.toUpperCase();
  const pascal = formerName[0].toUpperCase() + formerName.slice(1);
  assert.equal(brandViolations("deploy/start.sh", `export ${upper}_HOME=/tmp`).length, 1);
  assert.equal(brandViolations("Desktop.swift", `let update${pascal}Session = false`).length, 1);
  assert.equal(brandViolations(`docs/${formerName}-setup.md`, "").length, 1);
  assert.equal(brandViolations("apps/web/dist/index.html", `<title>${pascal}</title>`).length, 1);
  assert.deepEqual(brandViolations("docs/guide.md", "Pilot planning uses nohmi."), []);
});

test("does not exempt retired names in their previous owning files", () => {
  for (const [file, identifier] of [
    ["deploy/mac-mini/continuous-io.mjs", `${formerName}-local`],
    [
      "apps/desktop/macos/Sources/PersonalOsNative/PetPlacement.swift",
      `${formerName}.pet.position`,
    ],
    [
      "apps/api/src/connectors/notification-service.ts",
      `${formerName}/connector-notification/remote-identity/v1`,
    ],
  ]) {
    assert.equal(brandViolations(file, JSON.stringify(identifier)).length, 1);
  }
});
