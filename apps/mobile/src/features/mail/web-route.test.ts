import { expect, it } from "vitest";
import { isExpoMailRoute } from "./web-route";

const id = "f1000000-0000-4000-8000-00000000006d";
const other = "f1000000-0000-4000-8000-00000000006e";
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
    `?compose=new&thread=${id}`,
    `?thread=${id}&compose=reply`,
    `?view=sent&thread=${id}&compose=reply&layout=desktop`,
    `?thread=${id}&account=${id}`,
    `?mailbox=${id}`,
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(true);
});

it("owns the desktop split view and every account, mailbox, scope and search combination", () => {
  for (const q of [
    "?layout=desktop",
    `?layout=desktop&thread=${id}`,
    `?account=${id}&account=${other}&q=invoice`,
    `?account=${id}&account=${other}&thread=${id}&unread=1`,
    `?mailbox=${id}&unread=1`,
    `?view=snoozed&mailbox=${id}`,
    `?mailbox=${id}&view=starred&q=receipt&layout=desktop`,
    `?mailbox=${id}&view=sent&thread=${other}`,
    `?q=${"x".repeat(200)}`,
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(true);
});

it("owns legacy spellings the shared destination reads, so the workspace can canonicalize them", () => {
  for (const q of [
    `?view=all&thread=${id}`,
    "?view=all",
    "?view=starred&unread=1",
    "?unread=0",
    "?q=",
    `?thread=${id}&account=${other}`,
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(true);
});

it("owns draft conversations: drafts beside a conversation, and drafts with a mailbox (NOH-163)", () => {
  for (const q of [
    `?view=drafts&thread=${id}`,
    `?view=drafts&thread=${id}&compose=reply`,
    `?view=drafts&mailbox=${id}`,
    `?account=${id}&view=drafts&thread=${other}&layout=desktop`,
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(true);
});

it("leaves managed pages, reviews, replies without a conversation and invalid links on the web", () => {
  for (const q of [
    "?compose=reply",
    "?compose=forward",
    "?thread=bad",
    `?account=${id}&account=nope`,
    "?view=drafts&view=sent",
    `?thread=${id}&thread=${other}`,
    "?view=questions",
    "?view=lists",
    "?managed=lists",
    "?review=mail-question%3Aabc",
    "?layout=wide",
    "?unread=yes",
    `?q=${"x".repeat(201)}`,
  ])
    expect(isExpoMailRoute("/mail", q)).toBe(false);
  expect(isExpoMailRoute("/mail/decisions")).toBe(false);
  expect(isExpoMailRoute("/mail/review", "?question=abc")).toBe(false);
});
