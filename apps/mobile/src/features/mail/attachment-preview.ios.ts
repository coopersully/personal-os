import type { MailAttachmentContent } from "@personal-os/api-client";
import { requireNativeModule } from "expo";
import { withAttachmentFile } from "./attachment-file.ios";

const viewer = requireNativeModule<{
  thumbnailFile(uri: string, width: number): Promise<string>;
}>("MailPresentation");

/** The first page of a PDF or the picture, drawn by the iPhone. The file is deleted right after. */
export function attachmentPreview(content: MailAttachmentContent): Promise<string | null> {
  return withAttachmentFile(content, (uri) => viewer.thumbnailFile(uri, 340));
}

export const canPreview = (_file: { contentType: string }) => true;
