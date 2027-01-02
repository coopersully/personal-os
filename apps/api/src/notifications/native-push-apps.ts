import {
  type Database,
  nativePushDeliveries,
  nativePushDevices,
  nativePushEvents,
} from "@personal-os/database";
import type { ConnectionProblemWorkspace, WorkspaceAppId } from "@personal-os/domain";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Mail, Tasks, Calendar and Finances can each be on the iPhone as an app of their own, beside nohmi.
 * An alert goes to the workspace's app when that one can show it, and to nohmi otherwise: always
 * one of the two on a phone, never both.
 */
export type PushDevice = typeof nativePushDevices.$inferSelect;
type Store = Pick<Database, "delete" | "insert" | "select">;

const phoneOf = (device: Pick<PushDevice, "installationId" | "phoneId">) =>
  device.phoneId ?? device.installationId;

/** Apple addresses each app by its own bundle ID. */
export const pushTopic = (topic: string, app: PushDevice["app"]) =>
  app === "nohmi" ? topic : `app.personal-os.${app}`;

/** A broken account that several workspaces read is nohmi's to tell, in one alert. */
export function connectionApp(
  workspaces: readonly ConnectionProblemWorkspace[],
): ConnectionProblemWorkspace | null {
  const [only, ...rest] = workspaces;
  return only && !rest.length ? only : null;
}

/**
 * Whether the person wants alerts from this workspace's app. Calendar and Notes have no switch for
 * the whole app; each of their alerts has one of its own.
 */
export function ownAlertsOn(device: PushDevice): boolean {
  if (device.app === "mail") return device.mailEnabled;
  if (device.app === "finances") return device.financeEnabled;
  if (device.app === "tasks") return device.tasksEnabled;
  return device.app === "calendar" || device.app === "notes";
}

/** The devices of one person an alert goes to. `app` is the workspace whose own app would show it. */
export function alertDevices(
  devices: readonly PushDevice[],
  app: WorkspaceAppId | null,
  nohmiAllows: (device: PushDevice) => boolean,
): PushDevice[] {
  const own = devices.filter((device) => app !== null && device.app === app);
  const taken = new Set(own.map(phoneOf));
  return [
    // Turned off in its own app is off, not nohmi's to send instead.
    ...own.filter(ownAlertsOn),
    ...devices.filter(
      (device) => device.app === "nohmi" && !taken.has(phoneOf(device)) && nohmiAllows(device),
    ),
  ];
}

/** The workspace apps that show their own alerts on nohmi's iPhone. */
export async function appsOnPhone(
  tx: Pick<Store, "select">,
  userId: string,
  phoneId: string,
): Promise<PushDevice[]> {
  return tx
    .select()
    .from(nativePushDevices)
    .where(and(eq(nativePushDevices.userId, userId), eq(nativePushDevices.phoneId, phoneId)));
}

/**
 * Gives alerts that a workspace's own app could not show to nohmi on the same iPhone: `also`, the one
 * that just failed, and with `waiting` the ones still to be sent, for an app that is about to go.
 */
export async function handToNohmi(
  tx: Store,
  device: PushDevice,
  at: Date,
  nohmiAllows: (source: string, device: PushDevice) => boolean,
  which: { waiting?: boolean; also?: string | undefined },
) {
  if (!device.phoneId) return;
  const [nohmi] = await tx
    .select()
    .from(nativePushDevices)
    .where(
      and(
        eq(nativePushDevices.installationId, device.phoneId),
        eq(nativePushDevices.userId, device.userId),
        eq(nativePushDevices.app, "nohmi"),
      ),
    );
  if (!nohmi) return;
  const waiting = which.waiting
    ? await tx
        .select({ id: nativePushDeliveries.eventId })
        .from(nativePushDeliveries)
        .where(
          and(
            eq(nativePushDeliveries.deviceId, device.id),
            eq(nativePushDeliveries.state, "pending"),
          ),
        )
    : [];
  const ids = [...waiting.map(({ id }) => id), ...(which.also ? [which.also] : [])];
  if (!ids.length) return;
  const events = await tx
    .select({ id: nativePushEvents.id, source: nativePushEvents.sourceType })
    .from(nativePushEvents)
    .where(inArray(nativePushEvents.id, ids));
  const wanted = events.filter(({ source }) => nohmiAllows(source, nohmi));
  if (!wanted.length) return;
  await tx
    .insert(nativePushDeliveries)
    .values(
      wanted.map(({ id }) => ({
        eventId: id,
        deviceId: nohmi.id,
        audience: nohmi.audience,
        deviceRevision: nohmi.revision,
        nextAttemptAt: at,
      })),
    )
    .onConflictDoNothing();
}
