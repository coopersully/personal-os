import { ApiClientError } from "@personal-os/api-client";
import { describe, expect, it, vi } from "vitest";
import { createFinancePush, type FinancePushPorts, financePushPayload } from "./finance-push";

function setup() {
  const ports: FinancePushPorts = {
    api: {
      registerNativePushDevice: vi.fn(async () => ({ audience: "audience" })),
      disableNativePushDevice: vi.fn(async () => ({ disabled: true })),
      getNativePushEvent: vi.fn(async () => ({
        audience: "audience",
        destination: "finance_chat" as const,
      })),
    },
    current: vi.fn(() => true),
    permission: vi.fn(async () => true),
    token: vi.fn(async () => "apple-token"),
    installationId: vi.fn(async () => "installation"),
    readEnabled: vi.fn(async () => false),
    saveEnabled: vi.fn(async () => {}),
    clearPresented: vi.fn(async () => {}),
    open: vi.fn(),
    update: vi.fn(),
    environment: "production",
  };
  return { ports, push: createFinancePush(ports) };
}
const payload = { version: 1, kind: "finance", eventId: "event", audience: "audience" };
describe("native Finance push", () => {
  it("requires explicit opt-in before obtaining an Apple token", async () => {
    const { ports, push } = setup();
    await push.restore();
    await push.refresh();
    expect(ports.token).not.toHaveBeenCalled();
  });
  it("registers the native token with trusted environment and persists consent only after registration", async () => {
    const { ports, push } = setup();
    await push.change(true);
    expect(ports.api.registerNativePushDevice).toHaveBeenCalledWith({
      installationId: "installation",
      token: "apple-token",
      environment: "production",
      financeEnabled: true,
    });
    expect(ports.saveEnabled).toHaveBeenCalledWith(true);
  });
  it("shares the alert key only while Mail alerts are on", async () => {
    const { ports } = setup();
    ports.mail = { read: async () => false, save: async () => {}, update: () => {} };
    ports.alertKey = vi.fn(async () => "key");
    const push = createFinancePush(ports);
    await push.change(true);
    expect(ports.alertKey).not.toHaveBeenCalled();
    await push.change(true, "mail");
    expect(ports.api.registerNativePushDevice).toHaveBeenLastCalledWith(
      expect.objectContaining({ mailEnabled: true, alertKey: "key" }),
    );
  });
  it("registers without the alert key on a server that refuses it", async () => {
    const { ports } = setup();
    ports.mail = { read: async () => false, save: async () => {}, update: () => {} };
    ports.alertKey = async () => "key";
    const register = vi.mocked(ports.api.registerNativePushDevice);
    register.mockRejectedValueOnce(
      new ApiClientError({ code: "x", message: "Invalid", status: 400 }),
    );
    const push = createFinancePush(ports);
    await push.change(true, "mail");
    expect(register).toHaveBeenCalledTimes(2);
    expect(register.mock.lastCall?.[0]).not.toHaveProperty("alertKey");
    register.mockRejectedValueOnce(new ApiClientError({ code: "x", message: "Down", status: 503 }));
    await expect(push.refresh()).rejects.toThrow("Down");
    expect(register).toHaveBeenCalledTimes(3);
  });
  it("denial unregisters and does not persist opt-in", async () => {
    const { ports, push } = setup();
    vi.mocked(ports.permission).mockResolvedValue(false);
    await expect(push.change(true)).rejects.toThrow("iOS Settings");
    expect(ports.api.disableNativePushDevice).toHaveBeenCalled();
    expect(ports.token).not.toHaveBeenCalled();
    expect(ports.saveEnabled).not.toHaveBeenCalled();
  });
  it("revoked permission unregisters on foreground sync", async () => {
    const { ports, push } = setup();
    await push.change(true);
    vi.mocked(ports.permission).mockResolvedValue(false);
    await push.refresh();
    expect(ports.api.disableNativePushDevice).toHaveBeenCalled();
    expect(ports.clearPresented).toHaveBeenCalled();
  });
  it("syncs rotated Apple tokens", async () => {
    const { ports, push } = setup();
    await push.change(true);
    vi.mocked(ports.token).mockResolvedValue("rotated");
    await push.refresh();
    expect(ports.api.registerNativePushDevice).toHaveBeenLastCalledWith(
      expect.objectContaining({ token: "rotated" }),
    );
  });
  it("fences permission completion after account switch", async () => {
    const { ports, push } = setup();
    vi.mocked(ports.permission).mockImplementation(async () => {
      vi.mocked(ports.current).mockReturnValue(false);
      return true;
    });
    await expect(push.change(true)).rejects.toThrow("account changed");
    expect(ports.token).not.toHaveBeenCalled();
    expect(ports.api.registerNativePushDevice).not.toHaveBeenCalled();
  });
  it("fences token completion after logout", async () => {
    const { ports, push } = setup();
    vi.mocked(ports.token).mockImplementation(async () => {
      push.dispose();
      return "stale";
    });
    await expect(push.change(true)).rejects.toThrow("account changed");
    expect(ports.api.registerNativePushDevice).not.toHaveBeenCalled();
  });
  it("fences registration response after owner replacement", async () => {
    const { ports, push } = setup();
    vi.mocked(ports.api.registerNativePushDevice).mockImplementation(async () => {
      vi.mocked(ports.current).mockReturnValue(false);
      return { audience: "stale" };
    });
    await expect(push.change(true)).rejects.toThrow("account changed");
    expect(ports.saveEnabled).not.toHaveBeenCalled();
    expect(ports.update).not.toHaveBeenCalled();
  });
  it("validates current audience locally and against authenticated target, then deduplicates taps", async () => {
    const { ports, push } = setup();
    await push.change(true);
    await push.tap({ ...payload, audience: "other" });
    expect(ports.api.getNativePushEvent).not.toHaveBeenCalled();
    await push.tap(payload);
    await push.tap(payload);
    expect(ports.api.getNativePushEvent).toHaveBeenCalledTimes(1);
    expect(ports.open).toHaveBeenCalledTimes(1);
  });
  it("carries the broken connection an alert was about", async () => {
    const { ports, push } = setup();
    await push.change(true);
    const connection = { provider: "google" as const, accountId: "account", reconnect: true };
    vi.mocked(ports.api.getNativePushEvent).mockResolvedValue({
      audience: "audience",
      destination: "today",
      connection,
    });
    await push.tap({ ...payload, kind: "today" });
    expect(ports.open).toHaveBeenCalledWith("today", {
      eventId: "event",
      installationId: "installation",
      connection,
    });
  });
  it("rejects server audience mismatch and failed authorization", async () => {
    const { ports, push } = setup();
    await push.change(true);
    vi.mocked(ports.api.getNativePushEvent).mockResolvedValue({
      audience: "other",
      destination: "finance_chat",
    });
    await push.tap(payload);
    expect(ports.open).not.toHaveBeenCalled();
    vi.mocked(ports.api.getNativePushEvent).mockRejectedValue(new Error("forbidden"));
    await expect(push.tap(payload)).rejects.toThrow("forbidden");
    expect(ports.open).not.toHaveBeenCalled();
  });
  it("does not route a target resolving after logout", async () => {
    const { ports, push } = setup();
    await push.change(true);
    vi.mocked(ports.api.getNativePushEvent).mockImplementation(async () => {
      push.dispose();
      return { audience: "audience", destination: "finance_chat" };
    });
    await expect(push.tap(payload)).rejects.toThrow("account changed");
    expect(ports.open).not.toHaveBeenCalled();
  });
  it("persists opt-out and clears notifications", async () => {
    const { ports, push } = setup();
    await push.change(true);
    await push.change(false);
    expect(ports.saveEnabled).toHaveBeenLastCalledWith(false);
    expect(ports.clearPresented).toHaveBeenCalled();
    await push.tap(payload);
    expect(ports.open).not.toHaveBeenCalled();
  });
  it("rejects malformed payloads and local Task alerts", () => {
    for (const data of [
      null,
      {},
      { ...payload, version: 2 },
      { ...payload, kind: "other" },
      { owner: "owner", kind: "task", id: "one" },
      { ...payload, eventId: "" },
      { owner: "owner" },
    ])
      expect(financePushPayload(data)).toBeNull();
  });
});
it("compensates remote registration when persisting opt-in fails", async () => {
  const { ports, push } = setup();
  vi.mocked(ports.saveEnabled).mockRejectedValue(new Error("Keychain unavailable"));
  await expect(push.change(true)).rejects.toThrow("Keychain unavailable");
  expect(ports.api.registerNativePushDevice).toHaveBeenCalled();
  expect(ports.api.disableNativePushDevice).toHaveBeenCalledWith("installation");
  expect(ports.update).toHaveBeenCalledWith(false);
  await push.tap(payload);
  expect(ports.open).not.toHaveBeenCalled();
});
it.each(["finance_chat", "finance_attention", "finance_activity"] as const)(
  "routes the authenticated %s destination",
  async (destination) => {
    const { ports, push } = setup();
    await push.change(true);
    vi.mocked(ports.api.getNativePushEvent).mockResolvedValue({
      audience: "audience",
      destination,
    });
    await push.tap(payload);
    expect(ports.open).toHaveBeenCalledWith(destination, {
      eventId: "event",
      installationId: "installation",
    });
  },
);
it("still unregisters when persisting opt-out fails", async () => {
  const { ports, push } = setup();
  await push.change(true);
  vi.mocked(ports.saveEnabled).mockRejectedValue(new Error("Keychain unavailable"));
  await expect(push.change(false)).rejects.toThrow("Keychain unavailable");
  expect(ports.api.disableNativePushDevice).toHaveBeenCalledWith("installation");
  expect(ports.update).toHaveBeenLastCalledWith(false);
});

it("clears presented Finance notifications even when remote opt-out fails offline", async () => {
  const { ports, push } = setup();
  await push.change(true);
  vi.mocked(ports.api.disableNativePushDevice).mockRejectedValue(new Error("offline"));
  await expect(push.change(false)).rejects.toThrow("offline");
  expect(ports.saveEnabled).toHaveBeenLastCalledWith(false);
  expect(ports.update).toHaveBeenLastCalledWith(false);
  expect(ports.clearPresented).toHaveBeenCalledTimes(1);
  await push.tap(payload);
  expect(ports.open).not.toHaveBeenCalled();
});

it("registers Mail independently, restores Finance on Mail opt-out, and routes only verified Mail taps", async () => {
  const { ports } = setup();
  ports.mail = { read: vi.fn(async () => false), save: vi.fn(async () => {}), update: vi.fn() };
  const push = createFinancePush(ports);
  await push.change(true, "mail");
  expect(ports.api.registerNativePushDevice).toHaveBeenLastCalledWith(
    expect.objectContaining({ financeEnabled: false, mailEnabled: true }),
  );
  vi.mocked(ports.api.getNativePushEvent).mockResolvedValue({
    audience: "audience",
    destination: "mail_inbox",
    threadId: "thread",
  });
  await push.tap({ ...payload, kind: "mail" });
  expect(ports.open).toHaveBeenCalledWith("mail_inbox", {
    eventId: "event",
    installationId: "installation",
    threadId: "thread",
  });
  await push.change(true);
  await push.change(false, "mail");
  expect(ports.api.registerNativePushDevice).toHaveBeenLastCalledWith(
    expect.objectContaining({ financeEnabled: true }),
  );
  expect(ports.api.disableNativePushDevice).not.toHaveBeenCalled();
});

it("routes a verified morning briefing tap to Today for any opted-in device", async () => {
  const { ports, push } = setup();
  await push.change(true);
  vi.mocked(ports.api.getNativePushEvent).mockResolvedValue({
    audience: "audience",
    destination: "today",
  });
  await push.tap({ ...payload, kind: "today" });
  expect(ports.open).toHaveBeenCalledWith("today", {
    eventId: "event",
    installationId: "installation",
  });
  await push.change(false);
  await push.tap({ ...payload, kind: "today", eventId: "later" });
  expect(ports.open).toHaveBeenCalledTimes(1);
});

it("shows a default-on channel only while iOS allows it, without asking or saving anything", async () => {
  const { ports } = setup();
  const mail = { read: vi.fn(async () => true), save: vi.fn(async () => {}), update: vi.fn() };
  ports.mail = mail;
  vi.mocked(ports.readEnabled).mockResolvedValue(true);
  vi.mocked(ports.permission).mockResolvedValue(false);
  const push = createFinancePush(ports);
  await push.restore();
  expect(ports.update).toHaveBeenLastCalledWith(false);
  expect(mail.update).toHaveBeenLastCalledWith(false);
  expect(ports.api.registerNativePushDevice).not.toHaveBeenCalled();
  vi.mocked(ports.permission).mockResolvedValue(true);
  await push.refresh();
  expect(ports.update).toHaveBeenLastCalledWith(true);
  expect(mail.update).toHaveBeenLastCalledWith(true);
  expect(ports.api.registerNativePushDevice).toHaveBeenCalledWith(
    expect.objectContaining({ financeEnabled: true, mailEnabled: true }),
  );
  expect(ports.permission).not.toHaveBeenCalledWith(true);
  expect(ports.saveEnabled).not.toHaveBeenCalled();
  expect(mail.save).not.toHaveBeenCalled();
});

it("keeps a saved choice when turning it on is refused, so allowing notifications later works", async () => {
  const { ports, push } = setup();
  vi.mocked(ports.readEnabled).mockResolvedValue(true);
  vi.mocked(ports.permission).mockResolvedValue(false);
  await push.restore();
  await expect(push.change(true)).rejects.toThrow("iOS Settings");
  expect(ports.update).toHaveBeenLastCalledWith(false);
  vi.mocked(ports.permission).mockResolvedValue(true);
  await push.refresh();
  expect(ports.api.registerNativePushDevice).toHaveBeenCalledOnce();
  expect(ports.update).toHaveBeenLastCalledWith(true);
});

it("leaves a channel off when it was off before turning it on was refused", async () => {
  const { ports, push } = setup();
  vi.mocked(ports.permission).mockResolvedValue(false);
  await expect(push.change(true)).rejects.toThrow("iOS Settings");
  vi.mocked(ports.permission).mockResolvedValue(true);
  await push.refresh();
  expect(ports.api.registerNativePushDevice).not.toHaveBeenCalled();
});

it("shows both channels on once permission for one of them is granted", async () => {
  const { ports } = setup();
  ports.mail = { read: vi.fn(async () => true), save: vi.fn(async () => {}), update: vi.fn() };
  vi.mocked(ports.readEnabled).mockResolvedValue(true);
  vi.mocked(ports.permission).mockResolvedValue(false);
  const push = createFinancePush(ports);
  await push.restore();
  expect(ports.mail.update).toHaveBeenLastCalledWith(false);
  vi.mocked(ports.permission).mockResolvedValue(true);
  await push.change(true);
  expect(ports.update).toHaveBeenLastCalledWith(true);
  expect(ports.mail.update).toHaveBeenLastCalledWith(true);
});

describe("in a workspace's own app", () => {
  function own(id: "tasks" | "mail" | "calendar") {
    const { ports } = setup();
    ports.app = { id, phoneId: async () => "phone" };
    return { ports, push: createFinancePush(ports) };
  }
  it("registers while its alerts are off, so nohmi doesn't send them instead", async () => {
    const { ports, push } = own("tasks");
    await push.restore();
    expect(ports.api.registerNativePushDevice).toHaveBeenCalledWith({
      installationId: "installation",
      token: "apple-token",
      environment: "production",
      financeEnabled: false,
      app: "tasks",
      phoneId: "phone",
    });
    await push.change(true);
    expect(ports.api.registerNativePushDevice).toHaveBeenLastCalledWith(
      expect.objectContaining({ financeEnabled: false, tasksEnabled: true }),
    );
    await push.change(false);
    expect(ports.api.disableNativePushDevice).not.toHaveBeenCalled();
    expect(ports.saveEnabled).toHaveBeenLastCalledWith(false);
  });
  it("hands its alerts back to nohmi when iOS doesn't allow them", async () => {
    const { ports, push } = own("mail");
    vi.mocked(ports.permission).mockResolvedValue(false);
    await push.restore();
    expect(ports.api.registerNativePushDevice).not.toHaveBeenCalled();
    expect(ports.api.disableNativePushDevice).toHaveBeenCalledWith("installation");
  });
  it("opens the record a due alert was about", async () => {
    const { ports, push } = own("tasks");
    await push.restore();
    const task = { id: "one", kind: "reminder" as const };
    vi.mocked(ports.api.getNativePushEvent).mockResolvedValue({
      audience: "audience",
      destination: "task",
      task,
    });
    await push.tap({ ...payload, kind: "task" });
    expect(ports.open).toHaveBeenCalledWith("task", {
      eventId: "event",
      installationId: "installation",
      task,
    });
  });
});
