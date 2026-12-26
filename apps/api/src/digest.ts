import { createHash } from "node:crypto";

/** The hex SHA-256 of a text or bytes. */
export const sha256 = (value: string | Uint8Array): string =>
  createHash("sha256").update(value).digest("hex");

/** The hex SHA-256 of a value's JSON, for replay fingerprints. Key order changes it. */
export const sha256Json = (value: unknown): string => sha256(JSON.stringify(value));
