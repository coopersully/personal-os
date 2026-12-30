import type { Database } from "@personal-os/database";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../errors.js";
import { createNativePushRuntime } from "./native-push-runtime.js";

// 08:00 in UTC: the default-minute account below is due now.
const instant = new Date("2026-12-10T08:00:00.000Z");
const owner = (n: number) => ({
  minute: 480,
  userId: `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`,
  zone: "UTC",
});
const financeSource = (n: number) => ({
  createdAt: instant,
  key: `k${n}`,
  kind: "attention" as const,
  sourceId: `00000000-0000-4000-8000-${(900 + n).toString().padStart(12, "0")}`,
  sourceRevision: "1",
  sourceType: "contextual_question" as const,
  userId: owner(n).userId,
});

// Nobody's connection is failing here; connection-problems.integration.test.ts covers those.
const none: Record<string, () => unknown> = {
  from: () => none,
  innerJoin: () => none,
  where: () => none,
  orderBy: () => none,
  limit: async () => [],
};

function fakeDb(options: {
  morning: () => Promise<{ rows: unknown[] }>;
  finance?: unknown[];
  transaction?: () => Promise<unknown>;
}) {
  let call = 0;
  return {
    select: () => none,
    execute: vi.fn(async () => {
      call += 1;
      return call % 2 === 1 ? options.morning() : { rows: options.finance ?? [] };
    }),
    transaction: vi.fn(options.transaction ?? (async () => undefined)),
  } as unknown as Database & {
    execute: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
}

describe("createNativePushRuntime morning discovery", () => {
  it("logs one account's failure with its code and goes on to finance discovery and dispatch", async () => {
    const log = vi.fn();
    const dispatch = vi.fn(async () => {});
    const db = fakeDb({
      morning: async () => ({ rows: [owner(1)] }),
      transaction: async () => {
        throw new AppError("service_unavailable", "The push store is unavailable.");
      },
    });
    await createNativePushRuntime({
      db,
      dispatch,
      enabled: () => true,
      log,
      now: () => instant,
    }).run();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        errorCode: "service_unavailable",
        errorName: "AppError",
        event: "native_push_morning_discovery_failed",
        method: "SCHEDULER",
        path: "/internal/native-push/today-briefing/user",
        status: 503,
      }),
    );
    // The user id is not a request id and never reaches the log.
    expect(JSON.stringify(log.mock.calls[0]?.[0])).not.toContain(owner(1).userId);
    expect(db.execute).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("logs a failed pass without a code when the failure is not an error", async () => {
    const log = vi.fn();
    const dispatch = vi.fn(async () => {});
    const db = fakeDb({
      morning: async () => {
        throw "connection reset";
      },
    });
    await createNativePushRuntime({ db, dispatch, enabled: () => true, log }).run();
    const entry = log.mock.calls[0]?.[0];
    expect(entry).toMatchObject({
      errorName: "UnknownError",
      path: "/internal/native-push/today-briefing/pass",
    });
    expect(entry).not.toHaveProperty("errorCode");
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("continues a full page of due accounts from where the last pass stopped", async () => {
    const page = Array.from({ length: 100 }, (_, index) => owner(index + 1));
    const db = fakeDb({ morning: async () => ({ rows: page }) });
    const runtime = createNativePushRuntime({
      db,
      dispatch: async () => {},
      enabled: () => true,
      now: () => instant,
    });
    await runtime.run();
    await runtime.run();
    // Every due account was committed on the first pass, and the second pass read again.
    expect(db.transaction).toHaveBeenCalledTimes(200);
    const second = JSON.stringify(db.execute.mock.calls[2]?.[0]);
    expect(second).toContain(page[99]?.userId);
  });

  it("stops committing morning and finance events once the runtime is quiesced", async () => {
    const dispatch = vi.fn(async () => {});
    let runtime: ReturnType<typeof createNativePushRuntime> | undefined;
    const db = fakeDb({
      morning: async () => ({ rows: [owner(1), owner(2)] }),
      transaction: async () => {
        runtime?.quiesce();
      },
    });
    runtime = createNativePushRuntime({ db, dispatch, enabled: () => true, now: () => instant });
    await runtime.run();
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.execute).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("stops committing finance events once the runtime is quiesced mid-page", async () => {
    const dispatch = vi.fn(async () => {});
    let runtime: ReturnType<typeof createNativePushRuntime> | undefined;
    const db = fakeDb({
      morning: async () => ({ rows: [] }),
      finance: [financeSource(1), financeSource(2)],
      transaction: async () => {
        runtime?.quiesce();
      },
    });
    runtime = createNativePushRuntime({ db, dispatch, enabled: () => true, now: () => instant });
    await runtime.run();
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("carries on to finance discovery when closing choices cannot be looked up", async () => {
    const log = vi.fn();
    const dispatch = vi.fn(async () => {});
    let call = 0;
    const db = {
      select: () => none,
      execute: vi.fn(async () => {
        call += 1;
        if (call === 2) throw new Error("lookup failed");
        return { rows: [] };
      }),
      transaction: vi.fn(),
    } as unknown as Database;
    await createNativePushRuntime({
      closingChoices: vi.fn(),
      db,
      dispatch,
      enabled: () => true,
      log,
      now: () => instant,
    }).run();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        event: "native_push_closing_discovery_failed",
        path: "/internal/native-push/today-decision/pass",
      }),
    );
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
