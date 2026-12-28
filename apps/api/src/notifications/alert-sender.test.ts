import { createDecipheriv, randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { sealAlertSender } from "./alert-sender.js";

const key = randomBytes(32).toString("hex");
/** Opens a sender the way CryptoKit's `SealedBox(combined:)` reads it on the iPhone. */
function open(sealed: string, eventId: string) {
  const box = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), box.subarray(0, 12));
  decipher.setAAD(Buffer.from(eventId));
  decipher.setAuthTag(box.subarray(-16));
  return JSON.parse(
    Buffer.concat([decipher.update(box.subarray(12, -16)), decipher.final()]).toString("utf8"),
  );
}

it("seals who wrote for one alert, with their company's icon", () => {
  const from = { name: " Dana Lee ", address: "dana@mail.example.com" };
  const sealed = sealAlertSender(from, key, "event");
  expect(Buffer.from(sealed, "base64").toString("latin1")).not.toContain("Dana");
  expect(open(sealed, "event")).toEqual({
    name: "Dana Lee",
    address: from.address,
    icon: "https://icons.duckduckgo.com/ip3/example.com.ico",
  });
  expect(() => open(sealed, "another event")).toThrow();
});

it("falls back to the address, gives personal mail no company icon, and stays small", () => {
  const address = "dana@gmail.com";
  expect(open(sealAlertSender({ name: null, address }, key, "event"), "event")).toEqual({
    name: address,
    address,
  });
  const long = sealAlertSender(
    { name: "é".repeat(5000), address: `${"a".repeat(5000)}@x.com` },
    key,
    "event",
  );
  expect(long.length).toBeLessThan(2048);
});
