import { Directory, File, Paths } from "expo-file-system";

const folder = () => new Directory(Paths.document, "layout-choices");
const file = (key: string) => new File(folder(), key);

/** A choice that is on is a file that is there. Kept on this device only. */
export function readFlag(key: string) {
  try {
    return file(key).exists;
  } catch {
    return false;
  }
}

export function saveFlag(key: string, value: boolean) {
  try {
    const saved = file(key);
    if (value === saved.exists) return;
    if (!value) return saved.delete();
    const choices = folder();
    if (!choices.exists) choices.create({ intermediates: true });
    saved.create();
  } catch {
    // Without storage the choice lasts until the app closes.
  }
}
