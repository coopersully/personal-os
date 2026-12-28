import { ApiClientError } from "@personal-os/api-client";
import { expect, it } from "vitest";
import { ownReason, plainReason } from "./plain-reason";

const refused = (status: number, code: string, message: string) =>
  new ApiClientError({ status, code, message });

it.each([
  ["no answer", new TypeError("Failed to fetch"), "Check your connection and try again."],
  ["a refusal", refused(409, "conflict", "Choose a time zone first."), "Choose a time zone first."],
  ["a refusal without words", refused(400, "invalid", ""), "Try again in a moment."],
  [
    "no reason",
    refused(404, "http_error", "Request failed with status 404."),
    "Try again in a moment.",
  ],
  [
    "a draft its schema refused",
    Object.assign(new Error("[{}]"), { name: "ZodError" }),
    "Check what you entered and try again.",
  ],
  ["a server fault", refused(500, "internal", "relation is missing"), "Try again in a moment."],
  ["a fault in the code", new Error("x is undefined"), "Try again in a moment."],
  ["something thrown that is no error", "offline", "Try again in a moment."],
])("says %s in plain words", (_, error, words) => {
  expect(plainReason(error)).toBe(words);
});

it("repeats a sentence the work itself wrote, and nothing the network wrote", () => {
  expect(ownReason(new Error("Allow notifications in iOS Settings first."))).toBe(
    "Allow notifications in iOS Settings first.",
  );
  expect(ownReason(new TypeError("Network request failed"))).toBe(
    "Check your connection and try again.",
  );
  expect(ownReason(refused(503, "unavailable", "upstream"))).toBe("Try again in a moment.");
  expect(ownReason(new Error(""))).toBe("Try again in a moment.");
});
