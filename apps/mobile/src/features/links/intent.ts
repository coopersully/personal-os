import { finishConnectionPath } from "@personal-os/domain";
import { connectionAnswer } from "../settings/finish-connection";
import { isHandoffLink, isWebLink, nativeLink } from "./parse";
import { offerLink } from "./pending";

const appScheme = /^personal-os:\/\/\/?/i;

/**
 * A `personal-os://` link to a record, as widgets and Siri write it from a glance path
 * (`personal-os://tasks?task=…`, `personal-os://mail?thread=…`). It opens through the same table
 * as web record links; anything else returns null and keeps the router's own handling.
 */
export function schemeRecordLink(path: string, appOrigin: string) {
  if (!appScheme.test(path)) return null;
  // Today emits /tasks?reminder=<id>. Keep the web association and its strict parser unchanged.
  const route = path
    .replace(appScheme, "/")
    .replace(/^\/tasks\?reminder=([^&#]+)$/, "/reminders?reminder=$1");
  if (route.startsWith(`${finishConnectionPath}?`)) {
    const answer = connectionAnswer(route.slice(finishConnectionPath.length));
    return answer ? { kind: "connection" as const, answer } : null;
  }
  return nativeLink(`${appOrigin}${route}`, appOrigin);
}

/**
 * Handles a URL the system handed to the app. A web link (Universal Link) is never routed by its
 * web path: it is validated, queued for the signed-in shell, and the app starts on Today or stays
 * where it is. A return link for an open flow is dropped here. A custom-scheme record link is
 * queued the same way; other custom-scheme paths keep the router's own handling.
 */
export function redirectLink(path: string, initial: boolean, appOrigin: string): string | null {
  if (!isWebLink(path)) {
    const record = schemeRecordLink(path, appOrigin);
    if (!record) return path;
    offerLink(record);
    return initial ? "/" : null;
  }
  // A return link belongs to the flow that is already open; its parameters go no further.
  if (!isHandoffLink(path, appOrigin))
    offerLink(nativeLink(path, appOrigin) ?? { kind: "unsupported" });
  return initial ? "/" : null;
}
