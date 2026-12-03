import { expect, it } from "vitest";
import { isExpoMailRoute } from "./web-route";

const id = "f1000000-0000-4000-8000-00000000006d";
it("handles canonical Mail filters, folders, conversations, draft review and compose", () => {
  for (const q of [
    "",
    "?q=receipt",
    "?unread=1",
    "?view=drafts",
    "?view=sent",
    "?view=starred",
    "?view=snoozed",
    "?compose=new",
    `?thread=${id}&account=${id}`,
    `?mailbox=${id}`,
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(true);
});
it("leaves desktop layout, mixed filter semantics and unsupported links reachable", () => {
  for (const q of [
    "?layout=desktop",
    "?compose=reply",
    "?thread=bad",
    "?view=starred&unread=1",
    `?view=snoozed&mailbox=${id}`,
    "?view=drafts&view=sent",
    "?unread=0",
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(false);
  expect(isExpoMailRoute("/mail/decisions")).toBe(false);
});
