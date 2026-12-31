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
