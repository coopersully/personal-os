import { mergeBlocks, mergeTitle } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import type { StoredDraft } from "./session";

/**
 * Words that have not reached the server yet, kept on this device across closing the app. Two
 * windows can have the same page open, so each keeps its own copy and none writes over another's.
 */
const page = (owner: string, id: string) => `nohmi.note-draft.v1.${owner}.${id}.`;
const own = randomUUID();
/** Copies left by other windows whose words are part of this one's now, by page. */
const joined = new Map<string, Set<string>>();

const under = (prefix: string) =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix))
    .sort();
const read = (key: string): StoredDraft | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as StoredDraft | null;
  } catch {
    return null;
  }
};

export function readDraft(owner: string, id: string): StoredDraft | null {
  try {
    let draft = null as StoredDraft | null;
    const used = new Set<string>();
    for (const key of under(page(owner, id))) {
      const one = read(key);
      // Words begun from another version of the page wait until these are saved.
      if (!one || (draft && draft.base?.revision !== one.base?.revision)) continue;
      const { base } = one;
      draft = draft
        ? {
            ...draft,
            title: mergeTitle(base?.title ?? "", draft.title, one.title),
            blocks: mergeBlocks(base?.blocks ?? [], draft.blocks, one.blocks),
          }
        : one;
      used.add(key);
    }
    joined.set(id, used);
    return draft;
  } catch {
    return null;
  }
}
export function readDrafts(owner: string): StoredDraft[] {
  try {
    const prefix = `nohmi.note-draft.v1.${owner}.`;
    const ids = new Set(under(prefix).map((key) => key.slice(prefix.length).split(".")[0] ?? ""));
    return [...ids].flatMap((id) => readDraft(owner, id) ?? []);
  } catch {
    return [];
  }
}
/** Returns whether the device kept it. */
export function writeDraft(owner: string, draft: StoredDraft): boolean {
  try {
    localStorage.setItem(page(owner, draft.id) + own, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
export function forgetDraft(owner: string, id: string) {
  try {
    localStorage.removeItem(page(owner, id) + own);
    for (const key of joined.get(id) ?? []) localStorage.removeItem(key);
    joined.delete(id);
  } catch {
    // Without storage there is nothing to forget.
  }
}
