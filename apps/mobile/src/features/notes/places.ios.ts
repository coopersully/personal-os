import { Directory, File, Paths } from "expo-file-system";

/** Where the person was on a page: its folded sections, and the line they last wrote on. */
export type Place = { folded: string[]; at: string | null };
export const nowhere: Place = { folded: [], at: null };
const folder = () => new Directory(Paths.document, "note-places");
const file = (id: string) => new File(folder(), `${id}.json`);

/** Kept on this device only. Folding a section on the Mac leaves it open on the phone. */
export function readPlace(id: string): Place {
  try {
    const saved = file(id);
    return saved.exists ? { ...nowhere, ...JSON.parse(saved.textSync()) } : nowhere;
  } catch {
    return nowhere;
  }
}
export function keepPlace(id: string, place: Place) {
  try {
    const saved = file(id);
    if (!place.at && !place.folded.length) {
      if (saved.exists) saved.delete();
      return;
    }
    const places = folder();
    if (!places.exists) places.create({ intermediates: true });
    if (!saved.exists) saved.create();
    saved.write(JSON.stringify(place));
  } catch {
    // Without storage the page opens at its top, unfolded.
  }
}
