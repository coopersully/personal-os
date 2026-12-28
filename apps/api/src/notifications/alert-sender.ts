import { createCipheriv, randomBytes } from "node:crypto";
import type { MailAddress } from "@personal-os/domain";
import { senderIconUrl } from "@personal-os/domain/sender-icon";

/** APNs refuses an alert over 4 KB, so a sender can't bring a name of any length. */
const longestName = 120;
const longestAddress = 320;

/**
 * Who wrote, encrypted with the key one iPhone made for its alerts, so neither Apple nor the push
 * log sees a name. The layout is CryptoKit's combined AES-GCM box: 12-byte nonce, text, 16-byte
 * tag. The event's ID is bound in, so a sender can't be moved to another alert.
 * targets/notifications/AlertSender.swift opens it.
 */
export function sealAlertSender(from: MailAddress, key: string, eventId: string): string {
  const address = from.address.trim().slice(0, longestAddress);
  const icon = senderIconUrl(address);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), nonce);
  cipher.setAAD(Buffer.from(eventId));
  const text = JSON.stringify({
    name: Array.from(from.name?.trim() || address)
      .slice(0, longestName)
      .join(""),
    address,
    ...(icon ? { icon } : {}),
  });
  return Buffer.concat([
    nonce,
    cipher.update(text, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
