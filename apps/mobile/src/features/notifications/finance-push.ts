import { ApiClientError } from "@personal-os/api-client";
import type { NativePushConnection, NativePushEventDestination } from "@personal-os/domain";
/** Native APNs lifecycle. Async results are fenced by owner and session epoch. */
export interface FinancePushApi {
  registerNativePushDevice(input: {
    installationId: string;
    token: string;
    environment: "sandbox" | "production";
    financeEnabled: boolean;
    mailEnabled?: boolean;
    alertKey?: string;
  }): Promise<{ audience: string }>;
  disableNativePushDevice(installationId: string): Promise<unknown>;
  getNativePushEvent(
    eventId: string,
    installationId: string,
  ): Promise<{
    audience: string;
    destination: NativePushEventDestination["destination"];
    threadId?: string;
    connection?: NativePushConnection;
  }>;
}
export interface FinancePushPorts {
  api: FinancePushApi;
  current: () => boolean;
  permission: (request: boolean) => Promise<boolean>;
  token: () => Promise<string>;
  installationId: () => Promise<string>;
  /** Encrypts who wrote in a Mail alert; undefined when this build cannot show it. */
  alertKey?: () => Promise<string | undefined>;
  mail?: {
    read: () => Promise<boolean>;
    save: (value: boolean) => Promise<void>;
    update: (value: boolean) => void;
  };
  readEnabled: () => Promise<boolean>;
  saveEnabled: (enabled: boolean) => Promise<void>;
  clearPresented: () => Promise<void>;
  open: (
    destination: NativePushEventDestination["destination"],
    event: {
      eventId: string;
      installationId: string;
      threadId?: string;
      /** The one broken connection the alert was about. */
      connection?: NativePushConnection;
    },
  ) => void;
  update: (enabled: boolean) => void;
  environment: "sandbox" | "production";
}
export function financePushPayload(value: unknown): { eventId: string; audience: string } | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  return data.version === 1 &&
    (data.kind === "finance" || data.kind === "mail" || data.kind === "today") &&
    typeof data.eventId === "string" &&
    data.eventId.length > 0 &&
    typeof data.audience === "string" &&
    data.audience.length > 0
    ? { eventId: data.eventId, audience: data.audience }
    : null;
}
export function createFinancePush(ports: FinancePushPorts) {
  let active = true;
  let enabled = false;
  let mailEnabled = false;
  let audience: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const handled = new Set<string>();
  const current = () => active && ports.current();
  function check() {
    if (!current()) throw new Error("Your account changed. Please try again.");
  }
  function serial<T>(job: () => Promise<T>) {
    const result = queue.then(job, job);
    queue = result.catch(() => {});
    return result;
  }
  async function disable() {
    audience = null;
    const installationId = await ports.installationId();
    check();
    // Local cleanup must not wait for, or depend on, a reachable API.
    await Promise.all([ports.clearPresented(), ports.api.disableNativePushDevice(installationId)]);
    check();
  }
  /** Show a channel as on only while iOS lets it through. */
  function publish(allowed: boolean) {
    ports.update(enabled && allowed);
    ports.mail?.update(mailEnabled && allowed);
  }
  async function sync(request = false, rotatedToken?: string) {
    check();
    if (!enabled && !mailEnabled) {
      publish(false);
      await disable();
      return;
    }
    const allowed = await ports.permission(request);
    check();
    // A requested change is shown once it is registered and saved, not before.
    if (!request) publish(allowed);
    if (!allowed) {
      await disable();
      if (request) throw new Error("Allow notifications in iOS Settings to receive alerts.");
      return;
    }
    const token = rotatedToken ?? (await ports.token());
    check();
    const installationId = await ports.installationId();
    check();
    const alertKey = mailEnabled ? await ports.alertKey?.() : undefined;
    check();
    const device = {
      installationId,
      token,
      environment: ports.environment,
      financeEnabled: enabled,
      ...(mailEnabled ? { mailEnabled: true } : {}),
    };
    const registration = await ports.api
      .registerNativePushDevice({ ...device, ...(alertKey ? { alertKey } : {}) })
      .catch((error: unknown) => {
        // A server from before alert keys refuses one; alerts matter more than who wrote.
        if (!alertKey || !(error instanceof ApiClientError) || error.status !== 400) throw error;
        check();
        return ports.api.registerNativePushDevice(device);
      });
    check();
    audience = registration.audience;
  }
  return {
    restore: () =>
      serial(async () => {
        enabled = await ports.readEnabled();
        mailEnabled = (await ports.mail?.read()) ?? false;
        await sync();
      }),
    refresh: (rotatedToken?: string) => serial(() => sync(false, rotatedToken)),
    change: (value: boolean, channel: "finance" | "mail" = "finance") =>
      serial(async () => {
        check();
        const mail = channel === "mail";
        const persist = mail ? ports.mail?.save : ports.saveEnabled;
        const update = mail ? ports.mail?.update : ports.update;
        const previous = mail ? mailEnabled : enabled;
        if (!persist || !update) throw new Error("Notification settings are unavailable.");
        if (mail) mailEnabled = value;
        else enabled = value;
        audience = null;
        if (!value) {
          try {
            await persist(false);
          } finally {
            check();
            update(false);
            await sync();
          }
          return;
        }
        try {
          await sync(true);
          check();
          await persist(true);
          check();
          publish(true);
        } catch (error) {
          // The saved choice did not change, so it takes effect again once iOS allows it.
          if (mail) mailEnabled = previous;
          else enabled = previous;
          audience = null;
          if (current()) {
            update(false);
            await sync().catch(() => {});
          }
          throw error;
        }
      }),
    tap: (data: unknown) =>
      serial(async () => {
        const payload = financePushPayload(data);
        if (!current()) return false;
        // Keep launch responses available while registration is waiting for connectivity.
        const kind = (data as { kind?: string } | null)?.kind;
        // The morning briefing reaches any registered device, so either opt-in covers its tap.
        const optedIn =
          kind === "today" ? enabled || mailEnabled : kind === "mail" ? mailEnabled : enabled;
        if (optedIn && !audience) return false;
        if (!optedIn || !payload || payload.audience !== audience || handled.has(payload.eventId))
          return true;
        const installationId = await ports.installationId();
        check();
        const target = await ports.api.getNativePushEvent(payload.eventId, installationId);
        check();
        if (!optedIn || target.audience !== audience || payload.audience !== audience) return true;
        handled.add(payload.eventId);
        ports.open(target.destination, {
          eventId: payload.eventId,
          installationId,
          ...(target.threadId ? { threadId: target.threadId } : {}),
          ...(target.connection ? { connection: target.connection } : {}),
        });
        return true;
      }),
    dispose: () => {
      active = false;
      enabled = false;
      audience = null;
      handled.clear();
    },
  };
}
