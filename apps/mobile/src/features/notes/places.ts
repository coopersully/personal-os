/** Where the person was on a page: its folded sections, and the line they last wrote on. */
export type Place = { folded: string[]; at: string | null };
export const nowhere: Place = { folded: [], at: null };
const key = (id: string) => `nohmi.note-place.v1.${id}`;

/** Kept on this device only. Folding a section on the Mac leaves it open on the phone. */
export function readPlace(id: string): Place {
  try {
    return { ...nowhere, ...JSON.parse(localStorage.getItem(key(id)) ?? "{}") };
  } catch {
    return nowhere;
  }
}
export function keepPlace(id: string, place: Place) {
  try {
    if (place.at || place.folded.length) localStorage.setItem(key(id), JSON.stringify(place));
    else localStorage.removeItem(key(id));
  } catch {
    // Without storage the page opens at its top, unfolded.
  }
}

const tabKey = (id: string) => `nohmi.note-view.v1.${id}`;
/** Which of a collection's views was open here last. Another device keeps its own. */
export function readTab(id: string): string | null {
  try {
    return localStorage.getItem(tabKey(id));
  } catch {
    return null;
  }
}
export function keepTab(id: string, tab: string) {
  try {
    localStorage.setItem(tabKey(id), tab);
  } catch {
    // Without storage a collection opens on its first view.
  }
}
