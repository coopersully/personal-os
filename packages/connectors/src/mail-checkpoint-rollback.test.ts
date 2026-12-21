import { financeMailSenderAuthenticated, mailProviderAuthentication } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { createGoogleConnector, gmailTraversal } from "./google.js";
import { createICloudConnector, imapTraversal } from "./icloud.js";
import { createImapConnector } from "./imap.js";
import type { NormalizedRemoteMailThread } from "./types.js";

// Independent wire samples from the pinned reader in connector-reliability.md.
// Compare the candidate writer byte-for-byte, then start a fresh adapter on each sample.
function gmailSample(remainingThreadIds: string[], notBefore: string) {
  const json = JSON.stringify({
    version: 1,
    historical: true,
    traversal: "started",
    historyId: "fence",
    remainingThreadIds,
    reset: false,
    notBefore,
  });
  return `nohmi:gmail-sync:v1:${Buffer.from(json).toString("base64url")}`;
}

function imapSample(backfillEnd: number | null) {
  return JSON.stringify({
    mailboxes: [
      [
        "INBOX",
        {
          epoch: "100",
          fingerprint: "100:27:26:1:50",
          through: 26,
          high: 26,
          nextEnd: null,
          backfillEnd,
          resumeBackfill: false,
          uidNext: 27,
          total: 26,
        },
      ],
    ],
    version: 2,
  });
}

function untrustedStamp(provider: "google" | "icloud" | "imap") {
  return `${provider === "google" ? "mx.google.com" : "icloud.com"}; dmarc=pass header.from=bank.example`;
}

function expectUnverified(
  provider: "google" | "icloud" | "imap",
  threads: NormalizedRemoteMailThread[],
) {
  const message = threads[0]?.messages?.[0];
  expect(message?.authenticationResults).toEqual([untrustedStamp(provider)]);
  expect(message?.authenticationEvidence).toBeUndefined();
  const authentication = mailProviderAuthentication(provider, message?.authenticationEvidence);
  expect(authentication.dmarc).toBe("unknown");
  expect(financeMailSenderAuthenticated(authentication, ["bank.example"])).toBe(false);
}

describe("Mail checkpoint rollback compatibility", () => {
  it("resumes Gmail historical progress, respects cooldown and delivers only a later addition", async () => {
    const partial = gmailSample(["t25"], "2026-07-13T12:01:05.000Z");
    const terminal = gmailSample([], "2026-07-13T12:02:10.000Z");
    let clock = new Date("2026-07-13T12:00:00.000Z");
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/labels")) return Response.json({ labels: [] });
      if (url.pathname.endsWith("/history")) {
        const start = url.searchParams.get("startHistoryId");
        if (start === "legacy") return Response.json({ historyId: "fence" });
        expect(start).toBe("fence");
        return Response.json({
          historyId: "after",
          history: [
            { id: "arrival", messagesAdded: [{ message: { id: "m-live", threadId: "live" } }] },
          ],
        });
      }
      if (url.pathname.endsWith("/threads"))
        return Response.json({ threads: Array.from({ length: 26 }, (_, i) => ({ id: `t${i}` })) });
      expect(url.pathname).toContain("/threads/");
      const id = url.pathname.split("/").at(-1);
      return Response.json({
        id,
        messages: [
          {
            id: `m-${id}`,
            labelIds: ["INBOX"],
            payload: {
              mimeType: "text/plain",
              headers: [
                { name: "From", value: "billing@bank.example" },
                { name: "Authentication-Results", value: untrustedStamp("google") },
              ],
            },
          },
        ],
      });
    });
    const sync = async (token: string | null) => {
      const { syncMail } = createGoogleConnector({
        clientId: "client",
        clientSecret: "secret",
        redirectUri: "https://api.example.com/callback",
        fetch,
        now: () => clock,
      });
      if (!syncMail) throw new Error("Missing Gmail connector");
      return (
        await syncMail(
          {
            accessToken: "access",
            refreshToken: "refresh",
            tokenType: "Bearer",
            expiresAt: "2026-07-13T14:00:00.000Z",
            scope: "calendar",
          },
          token,
        )
      ).value;
    };
    const upgrade = await sync("legacy");
    const first = await sync(upgrade.nextSyncToken);
    expect(first.threads).toHaveLength(25);
    expect(first.threads.every((thread) => thread.historical)).toBe(true);
    expect(first.nextSyncToken).toBe(partial);
    expect(gmailTraversal(partial)).toBe("partial");
    fetch.mockClear();
    expect(await sync(partial)).toMatchObject({
      continuation: { deferred: true },
      nextSyncToken: partial,
      threads: [],
    });
    expect(fetch).not.toHaveBeenCalled();
    clock = new Date("2026-07-13T12:01:05.000Z");
    const resumed = await sync(partial);
    expect(resumed.reset).toBe(false);
    expect(resumed.threads).toMatchObject([{ remoteThreadId: "t25", historical: true }]);
    expectUnverified("google", resumed.threads);
    expect(resumed.nextSyncToken).toBe(terminal);
    expect(gmailTraversal(terminal)).toBe("traversed");
    expect(resumed.continuation).toBeUndefined();
    clock = new Date("2026-07-13T12:02:10.000Z");
    const delta = await sync(terminal);
    expect(delta.reset).toBe(false);
    expect(delta.threads).toMatchObject([{ remoteThreadId: "live", arrivals: ["m-live"] }]);
    expectUnverified("google", delta.threads);
  });

  it.each(["icloud", "imap"] as const)(
    "retains %s folder progress and never replays a drained listing",
    async (provider) => {
      const partial = imapSample(1);
      const terminal = imapSample(null);
      const fetch = vi.fn(async function* (range: string) {
        const [start, end] = range.split(":");
        for (let uid = Number(start); uid <= Number(end); uid++) {
          yield {
            uid,
            seq: uid,
            source: Buffer.from(
              `From: billing@bank.example\r\nAuthentication-Results: ${untrustedStamp(provider)}\r\nSubject: Invoice\r\n\r\nBody`,
            ),
          };
        }
      });
      const createImapClient = () =>
        ({
          connect: async () => undefined,
          fetch,
          getMailboxLock: async () => ({ release: vi.fn() }),
          list: async () => [
            {
              name: "Inbox",
              path: "INBOX",
              flags: new Set(),
              status: {
                highestModseq: 50n,
                messages: 26,
                uidNext: 27,
                uidValidity: 100n,
                unseen: 1,
              },
            },
          ],
          logout: async () => undefined,
          mailbox: { exists: 26, path: "INBOX", uidValidity: 100n },
        }) as never;
      const sync = (token: string | null) => {
        const credentials = {
          email: "test@icloud.com",
          appSpecificPassword: ["not", "a", "secret"].join("-"),
        };
        if (provider === "icloud")
          return createICloudConnector({ createImapClient }).syncMail(credentials, token);
        return createImapConnector({
          createImapClient,
          lookupMailHost: async () => [{ address: "103.168.172.43", family: 4 }],
        }).syncMail(
          {
            ...credentials,
            username: credentials.email,
            imap: { host: "imap.example.com", port: 993, security: "tls" },
            smtp: { host: "smtp.example.com", port: 465, security: "tls" },
          },
          token,
        );
      };
      const first = await sync(null);
      expect(first.threads).toHaveLength(25);
      expect(first.nextSyncToken).toBe(partial);
      expect(imapTraversal(partial)).toBe("partial");
      fetch.mockClear();
      const resumed = await sync(partial);
      expect(fetch.mock.calls.map(([range]) => range)).toEqual(["1:1"]);
      expect(resumed.reset).toBe(false);
      expect(resumed.threads).toMatchObject([{ remoteThreadId: "INBOX:100:1", historical: true }]);
      expectUnverified(provider, resumed.threads);
      expect(resumed.nextSyncToken).toBe(terminal);
      expect(resumed.continuation).toBeUndefined();
      expect(imapTraversal(terminal)).toBe("traversed");
      fetch.mockClear();
      const idle = await sync(terminal);
      expect(idle).toMatchObject({ reset: false, threads: [] });
      expect(idle.continuation).toBeUndefined();
      // The validated, unchanged mailbox may serialize fields in a different order.
      expect(JSON.parse(idle.nextSyncToken ?? "null")).toEqual(JSON.parse(terminal));
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
