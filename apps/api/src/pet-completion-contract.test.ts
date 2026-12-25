import { readFileSync } from "node:fs";
import { completeReminderInputSchema, completeTaskInputSchema } from "@personal-os/domain";
import { expect, it } from "vitest";

it("accepts the desktop pet completion bodies at the domain boundary", () => {
  const bodies = JSON.parse(
    readFileSync(new URL("../../desktop/fixtures/pet-completion.json", import.meta.url), "utf8"),
  );
  expect(completeTaskInputSchema.parse(bodies.task)).toEqual({});
  expect(completeReminderInputSchema.parse(bodies.reminder)).toEqual({ completed: true });
});

it("completes from a Mac notification with the same bodies", () => {
  // Rust cannot import the schemas, and task completion refuses a reminder's fields.
  const source = readFileSync(
    new URL("../../desktop/src-tauri/src/lifecycle.rs", import.meta.url),
    "utf8",
  );
  const [, notification = ""] = source.split(/^ {8}"complete" => \{$/m);
  const request = notification.slice(0, notification.indexOf('"active_reminder_complete"'));
  expect(request).toContain('path: format!("/v1/{kind}s/{id}/complete")');
  expect(request).toContain("body: Some(crate::pet::completion_body(kind).to_string())");
});
