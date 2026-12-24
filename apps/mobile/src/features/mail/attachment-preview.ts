import type { MailAttachmentContent } from "@personal-os/api-client";

/** The picture itself. A browser has no first page to draw for a PDF, so that keeps its icon. */
export async function attachmentPreview(content: MailAttachmentContent): Promise<string | null> {
  return /^image\/(png|jpeg|gif|webp)$/i.test(content.contentType)
    ? `data:${content.contentType};base64,${content.data}`
    : null;
}

/** Whether this kind of file is worth downloading for its preview here. */
export const canPreview = (label: string) => label === "Photo" || label === "Image";
