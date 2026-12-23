import type { MailAttachmentContent } from "@personal-os/api-client";

/**
 * Saves a downloaded attachment through the browser. It is always a plain download, so a page or
 * script sent as an attachment never runs on nohmi's own address.
 */
export async function openAttachmentFile(content: MailAttachmentContent) {
  const bytes = Uint8Array.from(atob(content.data), (character) => character.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = content.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
