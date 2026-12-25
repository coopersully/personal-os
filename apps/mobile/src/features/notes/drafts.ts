import type { StoredDraft } from "./session";

/** Words that have not reached the server yet, kept on this device across closing the app. */
const prefix = (owner: string) => `nohmi.note-draft.v1.${owner}.`;

export function readDrafts(owner: string): StoredDraft[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix(owner)))
      .flatMap((key) => {
        const saved = localStorage.getItem(key);
        return saved ? [JSON.parse(saved) as StoredDraft] : [];
      });
  } catch {
    return [];
  }
}
export function readDraft(owner: string, id: string): StoredDraft | null {
  try {
    const saved = localStorage.getItem(prefix(owner) + id);
    return saved ? (JSON.parse(saved) as StoredDraft) : null;
  } catch {
    return null;
  }
}
/** Returns whether the device kept it. */
export function writeDraft(owner: string, draft: StoredDraft): boolean {
  try {
    localStorage.setItem(prefix(owner) + draft.id, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
export function forgetDraft(owner: string, id: string) {
  try {
    localStorage.removeItem(prefix(owner) + id);
  } catch {
    // Without storage there is nothing to forget.
  }
}
