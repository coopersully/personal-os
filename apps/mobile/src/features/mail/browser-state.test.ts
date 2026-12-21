import { describe, expect, it } from "vitest";
import {
  adjacentThread,
  browserMailScope,
  mailKeyCommand,
  mailLocationWith,
  originatingMailbox,
  readMailLocation,
  staleMailThread,
} from "./browser-state";
import { mailboxFilterQuery } from "./logic";

const id = "f1000000-0000-4000-8000-00000000006d";
const other = "f1000000-0000-4000-8000-00000000006e";
const box = "f1000000-0000-4000-8000-00000000006f";

const read = (search: string) => {
  const location = readMailLocation(search);
  if (!location) throw new Error(`unreadable ${search}`);
  return location;
};

describe("reading the browser Mail address", () => {
  it("keeps canonical addresses and canonicalizes legacy and reordered ones", () => {
    expect(read(`?account=${id}&account=${other}&thread=${id}`)).toMatchObject({
      canonical: true,
    });
    for (const [written, href] of [
      [`?view=all&thread=${id}`, `/mail?thread=${id}`],
      ["?view=starred&unread=1", "/mail?view=starred"],
      ["?unread=0", "/mail"],
      ["?q=", "/mail"],
      [`?thread=${id}&account=${other}`, `/mail?account=${other}&thread=${id}`],
      [`?layout=desktop&mailbox=${box}`, `/mail?mailbox=${box}&layout=desktop`],
    ])
      expect(read(written)).toEqual(expect.objectContaining({ href, canonical: false }));
    expect(readMailLocation("?thread=bad")).toBeNull();
    expect(readMailLocation("?view=lists&unread=1")).toBeNull();
  });

  it("combines a mailbox with the list scope the way the web reader queries it", () => {
    const folder = { id: box, name: "Receipts", accountId: id, accountLabel: "Work" };
    expect(browserMailScope(read(`?mailbox=${box}&view=snoozed`).destination, folder)).toEqual({
      kind: "mailbox",
      mailboxId: box,
      title: "Receipts",
      account: "Work",
      filter: "snoozed",
    });
    expect(browserMailScope(read(`?mailbox=${box}&unread=1`).destination)).toEqual({
      kind: "mailbox",
      mailboxId: box,
      title: "Mailbox",
      account: "",
      filter: "unread",
    });
    expect(browserMailScope(read(`?mailbox=${box}`).destination)).not.toHaveProperty("filter");
    expect(browserMailScope(read("").destination)).toEqual({ kind: "inbox" });
    expect(browserMailScope(read(`?account=${id}&view=sent`).destination)).toEqual({
      kind: "sent",
    });
  });

  it("queries a narrowed mailbox with the same fields the web reader sends", () => {
    expect(mailboxFilterQuery(undefined)).toEqual({});
    expect(mailboxFilterQuery("unread")).toEqual({ unread: true });
    expect(mailboxFilterQuery("starred")).toEqual({ starred: true });
    expect(mailboxFilterQuery("snoozed")).toEqual({ snoozed: true });
    expect(mailboxFilterQuery("sent")).toEqual({ mailboxRole: "sent" });
  });

  it("changes one part of the address and keeps the rest", () => {
    const { destination } = read(
      `?account=${id}&account=${other}&mailbox=${box}&unread=1&q=invoice&layout=desktop`,
    );
    expect(mailLocationWith(destination, { thread: id })).toBe(
      `/mail?account=${id}&account=${other}&mailbox=${box}&thread=${id}&unread=1&q=invoice&layout=desktop`,
    );
    expect(mailLocationWith(destination, { q: "", layout: null, scope: "starred" })).toBe(
      `/mail?account=${id}&account=${other}&mailbox=${box}&view=starred`,
    );
  });
});

describe("returning from a conversation", () => {
  it("returns to the originating mailbox, scope, accounts, search and layout", () => {
    const { destination } = read(
      `?account=${id}&mailbox=${box}&thread=${other}&view=starred&q=receipt&layout=desktop`,
    );
    expect(originatingMailbox(destination)).toBe(
      `/mail?account=${id}&mailbox=${box}&view=starred&q=receipt&layout=desktop`,
    );
  });

  it("ends a reply with the conversation it belonged to", () => {
    const { destination } = read(`?mailbox=${box}&thread=${id}&compose=reply`);
    expect(originatingMailbox(destination)).toBe(`/mail?mailbox=${box}`);
    expect(mailLocationWith(destination, { scope: "sent", thread: null })).toBe(
      `/mail?mailbox=${box}&view=sent`,
    );
    expect(mailLocationWith(destination, { thread: other })).toBe(
      `/mail?mailbox=${box}&thread=${other}&compose=reply`,
    );
    expect(staleMailThread(destination, 404)?.href).toBe(`/mail?mailbox=${box}`);
    // A new message is not tied to a conversation and stays open beside the list.
    const writing = read(`?thread=${id}&compose=new`).destination;
    expect(originatingMailbox(writing)).toBe("/mail?compose=new");
  });

  it("recovers a stale conversation to its list with the shared notice, and retries others", () => {
    const { destination } = read(`?mailbox=${box}&thread=${id}&unread=1`);
    for (const status of [403, 404, 410])
      expect(staleMailThread(destination, status)).toEqual({
        href: `/mail?mailbox=${box}&unread=1`,
        notice: "This conversation is no longer available.",
      });
    expect(staleMailThread(destination, 500)).toBeNull();
    expect(staleMailThread(destination, undefined)).toBeNull();
  });
});

describe("keyboard selection", () => {
  const ids = ["a", "b", "c"];
  it("steps through listed conversations and stops at either end", () => {
    expect(adjacentThread(ids, null, 1)).toBe("a");
    expect(adjacentThread(ids, null, -1)).toBe("c");
    expect(adjacentThread(ids, "a", 1)).toBe("b");
    expect(adjacentThread(ids, "c", 1)).toBe("c");
    expect(adjacentThread(ids, "a", -1)).toBe("a");
    expect(adjacentThread(ids, "gone", 1)).toBe("a");
    expect(adjacentThread([], "a", 1)).toBeUndefined();
  });

  it("reads j, k and Escape, never from a field or a chord", () => {
    const key = (key: string, extra: object = {}) =>
      mailKeyCommand({
        key,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        target: { tagName: "BODY" },
        ...extra,
      });
    expect(key("j")).toBe("next");
    expect(key("k")).toBe("previous");
    expect(key("Escape")).toBe("close");
    expect(key("l")).toBe("replyLater");
    expect(key("l", { repeat: true })).toBeNull();
    expect(key("l", { ctrlKey: true })).toBeNull();
    expect(key("l", { isComposing: true })).toBeNull();
    expect(key("l", { target: { tagName: "INPUT" } })).toBeNull();
    expect(key("l", { target: { isContentEditable: true } })).toBeNull();
    expect(key("x")).toBeNull();
    expect(key("j", { metaKey: true })).toBeNull();
    expect(key("j", { ctrlKey: true })).toBeNull();
    expect(key("k", { altKey: true })).toBeNull();
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"])
      expect(key("j", { target: { tagName } })).toBeNull();
    expect(key("Escape", { target: { tagName: "DIV", isContentEditable: true } })).toBeNull();
    expect(key("j", { target: null })).toBe("next");
    const inDialog = {
      tagName: "BUTTON",
      closest: (selector: string) => selector.includes("dialog"),
    };
    expect(key("j", { target: inDialog })).toBeNull();
    expect(key("Escape", { target: inDialog })).toBeNull();
    expect(key("k", { target: { tagName: "BUTTON", closest: () => null } })).toBe("previous");
  });
});
