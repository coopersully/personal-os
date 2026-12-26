import { Directory, File, Paths } from "expo-file-system";
import type { StoredDraft } from "./session";

/** Words that have not reached the server yet, kept on this device across closing the app. */
const folder = (owner: string) => new Directory(Paths.document, "note-drafts", owner);
const file = (owner: string, id: string) => new File(folder(owner), `${id}.json`);
const read = (saved: File) => JSON.parse(saved.textSync()) as StoredDraft;

export function readDrafts(owner: string): StoredDraft[] {
  try {
    const drafts = folder(owner);
    if (!drafts.exists) return [];
    return drafts.list().flatMap((item) => {
      try {
        return item instanceof File ? [read(item)] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}
export function readDraft(owner: string, id: string): StoredDraft | null {
  try {
    const saved = file(owner, id);
    return saved.exists ? read(saved) : null;
  } catch {
    return null;
  }
}
/** Returns whether the device kept it. */
export function writeDraft(owner: string, draft: StoredDraft): boolean {
  try {
    const drafts = folder(owner);
    if (!drafts.exists) drafts.create({ intermediates: true });
    const saved = file(owner, draft.id);
    if (!saved.exists) saved.create();
    saved.write(JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
export function forgetDraft(owner: string, id: string) {
  try {
    const saved = file(owner, id);
    if (saved.exists) saved.delete();
  } catch {
    // The next save of this page forgets it.
  }
}
