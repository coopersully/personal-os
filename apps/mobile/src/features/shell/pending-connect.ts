import { unpackAuthorizeRequest } from "@personal-os/domain";

const key = "nohmi.pending-connect.v1";
/** As long as the emailed link itself works. */
const lifetimeMs = 24 * 60 * 60_000;

/**
 * An app's request that waits for the person to confirm their email. The emailed link opens a new
 * tab, which reads the request from here and carries on with it.
 */
export function rememberPendingConnect(search: string) {
  const request = new URLSearchParams(search).get("request");
  try {
    window.localStorage.setItem(key, JSON.stringify({ request, savedAt: Date.now() }));
  } catch {
    // Without storage the first tab still continues once the email is confirmed.
  }
}

/** The address of the waiting request, once. Only ever this app's own approval page. */
export function takePendingConnect(): string | undefined {
  try {
    const stored = window.localStorage.getItem(key);
    window.localStorage.removeItem(key);
    const { request, savedAt } = JSON.parse(stored ?? "{}");
    if (typeof request !== "string" || !(Date.now() - savedAt < lifetimeMs)) return undefined;
    if (!unpackAuthorizeRequest(request)) return undefined;
    return `/connect?${new URLSearchParams({ request })}`;
  } catch {
    return undefined;
  }
}
