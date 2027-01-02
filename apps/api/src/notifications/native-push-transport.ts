import { createPrivateKey, sign } from "node:crypto";
import { connect } from "node:http2";

export type NativePushProviderResult =
  "accepted" | "invalid_token" | "retryable" | "failed" | "uncertain";
/** The workspace a notification belongs to; the iPhone shows that workspace's icon and name. */
export type NativePushWorkspace = "calendar" | "finances" | "mail" | "notes" | "tasks" | "today";
type NativePushRoute = {
  version: 1;
  kind: "finance" | "mail" | "task" | "today";
  eventId: string;
  audience: string;
};
export type NativePushPayload = NativePushRoute & {
  aps: {
    alert: { title: string; body: string };
    /** Left out when the person wants this workspace silent. */
    sound?: "default";
    /** The number on the app's icon. Left out when nohmi has never counted. */
    badge?: number;
    /** Shows at once through a Focus or a scheduled summary, where the person allows it. */
    "interruption-level"?: "time-sensitive";
    /** Matched on the device by the iPhone Mail Focus filter; see MailFocus.swift. */
    "filter-criteria": NativePushFilterCriteria;
    /** Groups a workspace's notifications together in Notification Center. */
    "thread-id": string;
    /** Lets targets/notifications add the picture before iOS shows the alert. */
    "mutable-content": 1;
  };
  workspace: NativePushWorkspace;
  /** Who wrote, encrypted for this iPhone only; see alert-sender.ts. */
  sender?: string;
  /** expo-notifications hands the app only this key of a direct APNs payload when it is tapped. */
  body: NativePushRoute;
};
/** Changes only the number on the app's icon; nothing shows or sounds. */
export type NativePushBadgePayload = { aps: { badge: number } };
export type NativePushFilterCriteria = "finance" | "mail.agent" | "mail.new" | "mail.summary";
export type ApnsConfig = {
  enabled: boolean;
  teamId: string;
  keyId: string;
  privateKey: string;
  topic: string;
  environment: "production" | "sandbox";
};
type NativePushSend<Payload> = (input: {
  token: string;
  id: string;
  payload: Payload;
  /** The app it is for; nohmi unless said otherwise. */
  topic?: string;
  /** How long Apple keeps trying a phone that is off. An hour unless said otherwise. */
  lifetimeSeconds?: number;
}) => Promise<NativePushProviderResult>;
export type NativePushTransport = NativePushSend<NativePushPayload>;
export type NativePushBadgeTransport = NativePushSend<NativePushBadgePayload>;

export function classifyApnsResponse(status: number, reason?: string): NativePushProviderResult {
  if (status === 200) return "accepted";
  if (status === 410 || reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic")
    return "invalid_token";
  if (status === 429 || status === 500 || status === 503) return "retryable";
  return "failed";
}

/** Transport errors, including timeout, cannot prove whether APNs accepted a request. */
export function createApnsTransport(
  config: ApnsConfig,
  /** Apple's own reason for a refusal. It holds no token or content. */
  onRefused?: (refusal: { topic: string; status: number; reason: string }) => void,
): NativePushSend<NativePushPayload | NativePushBadgePayload> {
  let cachedJwt: { value: string; created: number } | undefined;
  return async ({ token, id, payload, topic = config.topic, lifetimeSeconds = 3600 }) => {
    if (!config.enabled) return "failed";
    const now = Math.floor(Date.now() / 1000);
    let jwt: string;
    try {
      if (!cachedJwt || now - cachedJwt.created >= 1800) {
        const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: config.keyId })).toString(
          "base64url",
        );
        const claims = Buffer.from(JSON.stringify({ iss: config.teamId, iat: now })).toString(
          "base64url",
        );
        const input = `${header}.${claims}`;
        const signature = sign("sha256", Buffer.from(input), {
          key: createPrivateKey(config.privateKey),
          dsaEncoding: "ieee-p1363",
        }).toString("base64url");
        cachedJwt = { value: `${input}.${signature}`, created: now };
      }
      jwt = cachedJwt.value;
    } catch {
      return "failed";
    }
    return new Promise<NativePushProviderResult>((resolve) => {
      const session = connect(
        config.environment === "production"
          ? "https://api.push.apple.com"
          : "https://api.sandbox.push.apple.com",
      );
      let settled = false;
      const finish = (result: NativePushProviderResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        session.destroy();
        resolve(result);
      };
      const deadline = setTimeout(() => finish("uncertain"), 10_000);
      session.on("error", () => finish("uncertain"));
      session.on("connect", () => {
        if (settled) return;
        try {
          const stream = session.request({
            ":method": "POST",
            ":path": `/3/device/${token}`,
            authorization: `bearer ${jwt}`,
            "apns-topic": topic,
            "apns-push-type": "alert",
            "apns-priority": "10",
            "apns-expiration": String(now + lifetimeSeconds),
            "apns-id": id,
            "content-type": "application/json",
          });
          let status = 0;
          let body = "";
          stream.on("response", (headers) => {
            status = Number(headers[":status"]);
          });
          stream.on("data", (chunk: Buffer) => {
            body += chunk.toString();
            if (body.length > 4096) finish("uncertain");
          });
          stream.on("error", () => finish("uncertain"));
          stream.on("end", () => {
            let reason: string | undefined;
            try {
              reason = (JSON.parse(body) as { reason?: string }).reason;
            } catch {
              /* Status still defines explicit rejection. */
            }
            if (!settled && status !== 200)
              onRefused?.({
                topic,
                status,
                reason: reason && /^\w{1,60}$/.test(reason) ? reason : "unknown",
              });
            finish(classifyApnsResponse(status, reason));
          });
          stream.end(JSON.stringify(payload));
        } catch {
          finish("uncertain");
        }
      });
    });
  };
}
