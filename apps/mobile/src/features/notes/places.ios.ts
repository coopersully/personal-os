import { Directory, File, Paths } from "expo-file-system";

/** Where the person was on a page: its folded sections, and the line they last wrote on. */
export type Place = { folded: string[]; at: string | null };
export const nowhere: Place = { folded: [], at: null };
const folder = () => new Directory(Paths.document, "note-places");
const file = (id: string) => new File(folder(), `${id}.json`);

const read = (name: string) => {
  try {
    const saved = file(name);
    return saved.exists ? JSON.parse(saved.textSync()) : null;
  } catch {
    return null;
  }
};
const keep = (name: string, value: object | string | null) => {
  try {
    const saved = file(name);
    if (value === null) {
      if (saved.exists) saved.delete();
      return;
    }
    const places = folder();
    if (!places.exists) places.create({ intermediates: true });
    if (!saved.exists) saved.create();
    saved.write(JSON.stringify(value));
  } catch {
    // Without storage the page opens at its top, unfolded, on its first view.
  }
};

/** Kept on this device only. Folding a section on the Mac leaves it open on the phone. */
export const readPlace = (id: string): Place => ({ ...nowhere, ...read(id) });
export const keepPlace = (id: string, place: Place) =>
  keep(id, place.at || place.folded.length ? place : null);

/** Which of a collection's views was open here last. Another device keeps its own. */
export const readTab = (id: string): string | null => {
  const tab = read(`${id}.view`);
  return typeof tab === "string" ? tab : null;
};
export const keepTab = (id: string, tab: string) => keep(`${id}.view`, tab);
