import type { MailAttachmentContent } from "@personal-os/api-client";
import { requireNativeModule } from "expo";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

const viewer = requireNativeModule<{ previewFile(uri: string, title: string): Promise<void> }>(
  "MailPresentation",
);

/** Holds a downloaded attachment as a file in the app's cache only while `use` runs. */
export async function withAttachmentFile<T>(
  content: MailAttachmentContent,
  use: (uri: string) => Promise<T>,
) {
  const folder = new Directory(Paths.cache, `mail-attachment-${randomUUID()}`);
  try {
    folder.create();
    const file = new File(folder, content.filename);
    file.create();
    await file.write(content.data, { encoding: "base64" });
    return await use(file.uri);
  } finally {
    if (folder.exists) folder.delete();
  }
}

/** Opens a downloaded attachment in the iPhone's own viewer, which can share, save and print it. */
export async function openAttachmentFile(content: MailAttachmentContent) {
  await withAttachmentFile(content, (uri) => viewer.previewFile(uri, content.filename));
}
