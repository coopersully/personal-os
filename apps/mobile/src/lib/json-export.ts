import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { Platform, Share } from "react-native";

import { canDownloadText, downloadText } from "./download";
export function jsonExportMode() {
  if (Platform.OS === "web" && canDownloadText()) return "download";
  return Platform.OS === "ios" && typeof Share?.share === "function" ? "share" : "unavailable";
}

/** The feature supplies only data it may disclose and rechecks its own session after any await. */
export async function exportJsonFile(
  data: unknown,
  name: string,
  title: string,
  current: () => boolean,
) {
  if (!current()) return false;
  const mode = jsonExportMode();
  if (mode === "unavailable") return false;
  const contents = JSON.stringify(data, null, 2);
  if (mode === "download") {
    downloadText(`${name}.json`, contents);
    return true;
  }
  const file = new File(Paths.cache, `${name}-${randomUUID()}.json`);
  try {
    await file.write(contents);
    if (!current()) return false;
    const result = await Share.share({ title, url: file.uri });
    return current() && result.action === Share.sharedAction;
  } finally {
    if (file.exists) file.delete();
  }
}
