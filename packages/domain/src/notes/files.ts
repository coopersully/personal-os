import { z } from "zod";
import { idSchema } from "../common.js";

/**
 * Pictures in Notes. A client makes one small enough before it is sent, which also drops where it was
 * taken, so a page opens quickly and nothing travels that the person did not mean to keep.
 */
export const noteFileLimits = {
  bytes: 2_500_000,
  /** The longest side a client sends. */
  side: 2000,
  /** What a picture sent as it is may unfold to, so a small file can't fill a phone's memory. */
  pixels: 4_000_000,
  /** Everything one person keeps. */
  total: 1_000_000_000,
} as const;
export const noteFileTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type NoteFileType = (typeof noteFileTypes)[number];

export const createNoteFileInputSchema = z.object({
  /** Made by the client, so a retry finds the picture it already sent. */
  id: idSchema,
  data: z.base64().max(Math.ceil(noteFileLimits.bytes / 3) * 4, "That picture is too large."),
});
export type CreateNoteFileInput = z.input<typeof createNoteFileInputSchema>;
export type NoteFile = { id: string; type: NoteFileType; width: number; height: number };
export type NoteFileContent = NoteFile & { data: string };

/** What a picture is and how large, read from its first bytes and not from what it is called. */
export function readImage(bytes: Uint8Array): Omit<NoteFile, "id"> | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (from: number, length: number) =>
    String.fromCharCode(...bytes.subarray(from, from + length));
  const sized = (type: NoteFileType, width: number, height: number) =>
    width > 0 && height > 0 && width * height <= noteFileLimits.pixels
      ? { type, width, height }
      : null;
  if (bytes.length < 30) return null;
  if (text(1, 3) === "PNG" && bytes[0] === 0x89 && text(12, 4) === "IHDR")
    return sized("image/png", view.getUint32(16), view.getUint32(20));
  if (/^GIF8[79]a$/.test(text(0, 6)))
    return sized("image/gif", view.getUint16(6, true), view.getUint16(8, true));
  if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
    const kind = text(12, 4);
    if (kind === "VP8 ")
      return sized(
        "image/webp",
        view.getUint16(26, true) & 0x3fff,
        view.getUint16(28, true) & 0x3fff,
      );
    if (kind === "VP8L") {
      const packed = view.getUint32(21, true);
      return sized("image/webp", (packed & 0x3fff) + 1, ((packed >> 14) & 0x3fff) + 1);
    }
    if (kind === "VP8X") {
      const side = (at: number) => view.getUint16(at, true) + ((bytes[at + 2] as number) << 16) + 1;
      return sized("image/webp", side(24), side(27));
    }
    return null;
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  // A JPEG is a row of parts, and one of them says how large the picture is.
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) return null;
    const mark = bytes[at + 1] as number;
    if (mark === 0xff) {
      at += 1;
      continue;
    }
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark))
      return sized("image/jpeg", view.getUint16(at + 7), view.getUint16(at + 5));
    const alone = mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8);
    at += alone ? 2 : 2 + Math.max(2, view.getUint16(at + 2));
  }
  return null;
}
