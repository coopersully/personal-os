import {
  type AgentAccessArea,
  type AgentAccessLevel,
  agentAccessAreas,
  type ConnectedApp,
} from "@personal-os/domain";
import type { Href } from "expo-router";
import { relativeTime } from "../../components/when";

export const appPath = (id: string) => `/settings/agents/app?id=${id}` as Href;

/** The four workspaces an app is drawn against. */
export const wiredAreas = ["mail", "tasks", "calendar", "finances"] as const;
export type WiredArea = (typeof wiredAreas)[number];

export type AppBrand = "claude" | "codex" | "chatgpt";
const localHost = /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/;
const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * The mark follows the address an app signs in from. Any app can call itself Claude, so its name
 * only counts for a program on the person's own computer, which has no address to go by.
 */
export function brandOf(name: string, host: string | null): AppBrand | undefined {
  if (!host) return undefined;
  if (host === "claude.ai" || host === "claude.com") return "claude";
  if (under(host, "chatgpt.com") || under(host, "openai.com")) return "chatgpt";
  if (!localHost.test(host)) return undefined;
  return /^claude\b/i.test(name) ? "claude" : /^codex\b/i.test(name) ? "codex" : undefined;
}

/** Local apps return to a port on this computer, which means nothing to a person. */
export const placeOf = (host: string) => (localHost.test(host) ? "an app on your computer" : host);

export const levelOf = (app: ConnectedApp, area: AgentAccessArea): AgentAccessLevel =>
  app.access[area] ?? "off";

const dayMs = 24 * 60 * 60_000;
/** Three weeks without a request. A new connection gets the same three weeks to be used. */
export const isUnused = (app: ConnectedApp, now: Date) =>
  now.getTime() - new Date(app.lastUsedAt ?? app.connectedAt).getTime() > 21 * dayMs;
/** Something it did lately, or an agent it runs. */
const isWorking = (app: ConnectedApp, now: Date) =>
  app.live &&
  !isUnused(app, now) &&
  (app.agents.length > 0 ||
    (!!app.lastUsedAt && now.getTime() - new Date(app.lastUsedAt).getTime() < 7 * dayMs));

const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
export const countWord = (count: number) => words[count] ?? count.toLocaleString();

/** "Runs 5 agents", or when it was last here. */
export function appLine(app: ConnectedApp) {
  if (!app.live) return "Signed out";
  if (app.agents.length)
    return `Runs ${app.agents.length} ${app.agents.length === 1 ? "agent" : "agents"}`;
  return app.lastUsedAt ? `Used ${relativeTime(app.lastUsedAt)}` : "Not used yet";
}
/** "Expires in 41 days", or when it was last used. */
export function keyLine(app: ConnectedApp, now: Date) {
  if (!app.expiresAt) return appLine(app);
  const days = Math.ceil((new Date(app.expiresAt).getTime() - now.getTime()) / dayMs);
  return days <= 1 ? "Expires today" : `Expires in ${days} days`;
}

const listed = (names: string[]) => new Intl.ListFormat("en-US").format(names);
/** What one app can do, as a sentence for its page. */
export function appTitle(
  app: ConnectedApp,
  labels: Record<AgentAccessArea, { label: string }>,
  open: (area: WiredArea) => boolean,
) {
  if (!app.live) return `${app.name} is signed out`;
  const reach = wiredAreas.filter(open);
  const at = (level: AgentAccessLevel, areas: readonly AgentAccessArea[]) =>
    areas.filter((area) => levelOf(app, area) === level);
  const changes = at("change", reach);
  if (reach.length > 1 && changes.length === reach.length) return `${app.name} can do it all`;
  // A connection that reaches no workspace still reaches Memory, Today or Texting.
  const areas = [reach, agentAccessAreas].find((some) => at("off", some).length < some.length);
  if (!areas) return `${app.name} can’t see anything`;
  const change = at("change", areas);
  const some = change.length ? change : at("read", areas);
  const names =
    some.length > 2 ? `${some.length} workspaces` : listed(some.map((a) => labels[a].label));
  return `${app.name} can ${change.length ? "change" : "read"} ${names}`;
}

/** The title over every app: trouble first, then how many are at work. */
export function appsTitle(apps: readonly ConnectedApp[], now: Date) {
  const out = apps.find((app) => !app.live);
  if (out) return `${out.name} is signed out`;
  if (!apps.length) return "Connect the AI you already use";
  // A key belongs to a script, so it is never one of the person's apps.
  const working = apps.filter((app) => app.kind === "app" && isWorking(app, now)).length;
  if (!working) return "Your apps are quiet";
  return `${countWord(working)} ${working === 1 ? "app is" : "apps are"} working for you`;
}

/** The ways to connect, each with a short page of its own. */
export const connectKinds = ["claude", "claude-code", "codex", "chatgpt", "other"] as const;
export type ConnectKind = (typeof connectKinds)[number];
export const connectPath = (kind: ConnectKind) => `/settings/agents/setup?app=${kind}` as Href;

/** The page for signing an app in again. */
export function reconnectKind(app: ConnectedApp): ConnectKind {
  const local = !!app.returnsTo && localHost.test(app.returnsTo);
  const brand = brandOf(app.name, app.returnsTo);
  if (brand === "claude") return local ? "claude-code" : "claude";
  if (brand) return brand;
  return "other";
}
