import { createHash } from "node:crypto";
import { mailRecipientInputSchema } from "@personal-os/domain";
import nodemailer, { type SendMailOptions } from "nodemailer";
import { z } from "zod";
import type { SendRemoteMailInput } from "./types.js";

/** Server-owned transport capabilities. Raw Gmail MIME has no separate blind envelope. */
export type MailMimeCapabilities = {
  html: boolean;
  attachments: boolean;
  bccEnvelope: boolean;
  maxBytes: number;
};
export const DISABLED_EXTENDED_MAIL_MIME: Readonly<MailMimeCapabilities> = Object.freeze({
  html: false,
  attachments: false,
  bccEnvelope: false,
  maxBytes: 20_000_000,
});
const fileSchema = z.strictObject({
  id: z.string().min(1),
  ownerId: z.string().min(1),
  objectRevision: z.string().min(1),
  filename: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[^\r\n\0]+$/),
  contentType: z
    .string()
    .max(255)
    .regex(/^[\w!#$&^_.+-]+\/[\w!#$&^_.+-]+$/),
  size: z.number().int().nonnegative(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  bytesBase64: z.string(),
});
export type VerifiedMailMimeFile = z.infer<typeof fileSchema>;

/** No path, URL, caller header or stream is accepted. All bytes are already verified data.
 * Owner/object access must also have been checked at pickup; this helper grants no authority.
 */
export function mailDeliveryMime(
  input: SendRemoteMailInput,
  capability: Readonly<MailMimeCapabilities>,
): SendMailOptions {
  if (input.html !== undefined && !capability.html) throw new Error("HTML delivery is unsupported");
  if (input.files?.length && !capability.attachments)
    throw new Error("Attachment delivery is unsupported");
  if (input.bcc?.length && !capability.bccEnvelope)
    throw new Error("Blind recipients require a separate supported envelope");
  if (input.files && input.files.length > 20) throw new Error("Too many attachments");
  const recipients = (values: typeof input.to) =>
    values.map((value) => {
      const address = mailRecipientInputSchema.parse(value);
      return { address: address.address, ...(address.name ? { name: address.name } : {}) };
    });
  const to = recipients(input.to),
    cc = recipients(input.cc),
    bcc = recipients(input.bcc ?? []);
  const descriptors = (input.files ?? []).map((file) => fileSchema.parse(file));
  const textSize = Buffer.byteLength(input.body) + Buffer.byteLength(input.html ?? "");
  let total = textSize;
  const encodedSize = (size: number) =>
    4 * Math.ceil(size / 3) + 2 * Math.ceil((4 * Math.ceil(size / 3)) / 76);
  let mimeEstimate = 8192 + encodedSize(textSize) + 2048 * (to.length + cc.length + bcc.length);
  for (const file of descriptors) {
    if (file.bytesBase64.length !== 4 * Math.ceil(file.size / 3))
      throw new Error("Attachment size changed");
    total += file.size;
    mimeEstimate += encodedSize(file.size) + 4096;
  }
  if (
    !Number.isSafeInteger(capability.maxBytes) ||
    capability.maxBytes <= 0 ||
    !Number.isSafeInteger(total) ||
    total > capability.maxBytes ||
    mimeEstimate > capability.maxBytes
  )
    throw new Error("Message size limit exceeded");
  const attachments = descriptors.map((file) => {
    const content = Buffer.from(file.bytesBase64, "base64");
    if (
      content.toString("base64") !== file.bytesBase64 ||
      content.byteLength !== file.size ||
      createHash("sha256").update(content).digest("hex") !== file.contentHash
    )
      throw new Error("Attachment bytes changed");
    return { filename: file.filename, contentType: file.contentType, content };
  });
  if (
    [input.subject, input.from, input.inReplyTo ?? "", ...(input.references ?? [])].some((value) =>
      /[\r\n]/.test(value),
    )
  )
    throw new Error("Invalid message header");
  return {
    from: input.from,
    to,
    cc,
    subject: input.subject,
    text: input.body,
    ...(input.html !== undefined ? { html: input.html } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(input.inReplyTo ? { inReplyTo: input.inReplyTo } : {}),
    ...(input.references?.length ? { references: [...input.references] } : {}),
    ...(capability.bccEnvelope
      ? {
          envelope: {
            from: input.from,
            to: [...new Set([...to, ...cc, ...bcc].map((value) => value.address))],
          },
        }
      : {}),
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

/** Local stream composition only; cannot contact a provider or dereference external data. */
export async function renderMailMime(
  input: SendRemoteMailInput,
  capability: Readonly<MailMimeCapabilities>,
) {
  const composer = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: "windows",
  });
  const result = await composer.sendMail(mailDeliveryMime(input, capability));
  const raw = Buffer.isBuffer(result.message)
    ? Buffer.from(result.message)
    : Buffer.from(String(result.message));
  if (raw.byteLength > capability.maxBytes) throw new Error("Encoded MIME size limit exceeded");
  return { raw, envelope: result.envelope };
}
