import type { MailAttachmentContent } from "@personal-os/api-client";
import { requireNativeModule } from "expo";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

const viewer = requireNativeModule<{ previewFile(uri: string, title: string): Promise<void> }>(
  "MailPresentation",
);

/**
 * Opens a downloaded attachment in the iPhone's own viewer, which can share, save and print it.
 * The file sits in the app's cache only while the viewer is open.
 */
export async function openAttachmentFile(content: MailAttachmentContent) {
  const folder = new Directory(Paths.cache, `mail-attachment-${randomUUID()}`);
  try {
    folder.create();
    const file = new File(folder, content.filename);
    file.create();
    await file.write(content.data, { encoding: "base64" });
    await viewer.previewFile(file.uri, content.filename);
  } finally {
    if (folder.exists) folder.delete();
  }
}
