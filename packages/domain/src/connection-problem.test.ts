import { describe, expect, it } from "vitest";
import {
  type ConnectionProblem,
  connectionAlertBody,
  connectionProblemGap,
  connectionProblemReason,
  connectionProblemTitle,
} from "./connection-problem.js";

const problem = (change: Partial<ConnectionProblem> = {}): ConnectionProblem => ({
  id: "00000000-0000-4000-8000-000000000001",
  provider: "google",
  name: "sam@example.com",
  workspaces: ["mail"],
  fix: "reconnect",
  lastWorkedAt: "2026-12-30T19:14:00.000Z",
  financeAccountId: null,
  ...change,
});
const bank = problem({ provider: "plaid", name: "Hometown Bank", workspaces: ["finances"] });

describe("the words for a broken connection", () => {
  it("names what is missing, once, in a fixed order", () => {
    expect(connectionProblemTitle([problem()])).toBe("New email isn’t arriving");
    expect(connectionProblemTitle([bank])).toBe("New transactions aren’t arriving");
    expect(connectionProblemTitle([problem({ workspaces: ["calendar", "mail"] })])).toBe(
      "New email and events aren’t arriving",
    );
    expect(connectionProblemTitle([bank, problem(), problem({ workspaces: ["calendar"] })])).toBe(
      "New email, events and transactions aren’t arriving",
    );
  });

  it("says only what the open workspace is missing", () => {
    expect(
      connectionProblemTitle([problem({ workspaces: ["mail", "calendar"] })], "calendar"),
    ).toBe("New events aren’t arriving");
  });

  it("says who let go, or that nohmi is still trying", () => {
    expect(connectionProblemReason(problem())).toBe(
      "Google stopped letting nohmi into sam@example.com.",
    );
    expect(connectionProblemReason(problem({ provider: "icloud", name: "sam@icloud.com" }))).toBe(
      "Apple stopped letting nohmi into sam@icloud.com.",
    );
    expect(connectionProblemReason(bank)).toBe("Hometown Bank stopped letting nohmi in.");
    expect(connectionProblemReason(problem({ fix: "wait" }))).toBe(
      "nohmi can’t get through to sam@example.com right now, and keeps trying.",
    );
    expect(connectionProblemReason({ ...bank, fix: "wait" })).toBe(
      "nohmi can’t get through to Hometown Bank right now.",
    );
  });

  it("says since when, in the person's time zone", () => {
    const now = new Date("2026-12-30T22:00:00.000Z");
    const gap = (change: Partial<ConnectionProblem>, only?: "mail" | "calendar") =>
      connectionProblemGap(problem(change), "America/Chicago", now, only);
    const both = { workspaces: ["calendar", "mail"] } satisfies Partial<ConnectionProblem>;
    expect(gap({})).toEqual({ missing: "No new email", since: "Since 1:14 PM" });
    expect(gap({ lastWorkedAt: "2026-12-29T19:14:00.000Z" }).since).toBe("Since yesterday");
    expect(gap({ ...both, lastWorkedAt: "2026-12-05T19:14:00.000Z" })).toEqual({
      missing: "No new email or events",
      since: "Since Dec 5",
    });
    expect(gap(both, "calendar").missing).toBe("No new events");
    expect(gap({ lastWorkedAt: null }).since).toBe("Nothing yet");
  });

  it("keeps the address and the bank out of the notification", () => {
    expect(connectionAlertBody([problem()])).toBe(
      "New email isn’t arriving. Google stopped letting nohmi in. Tap to reconnect.",
    );
    expect(connectionAlertBody([{ ...bank, fix: "wait" }])).toBe(
      "New transactions aren’t arriving. nohmi can’t get through to your bank right now.",
    );
    expect(connectionAlertBody([problem({ provider: "imap", fix: "wait" })])).toBe(
      "New email isn’t arriving. nohmi can’t get through to the mail server right now.",
    );
    expect(connectionAlertBody([problem(), bank])).toBe(
      "New email and transactions aren’t arriving. 2 connections need a look.",
    );
  });
});
