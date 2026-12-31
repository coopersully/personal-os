import { type ImportFile, isImportPicture } from "@personal-os/domain";
import { strFromU8, unzipSync } from "fflate";
import { picturesFrom } from "./choose-pictures";

export type Opened = { files: ImportFile[]; picture: (path: string) => Promise<{ data: string }> };
/** More than this at once would not fit in the browser's memory. */
const most = 1_500_000_000;
const words = /\.(?:md|markdown|csv)$/i;
const tooMuch = () =>
  new Error("That is more than nohmi can read at once. Export one part of it at a time.");
const kinds: Record<string, string> = { jpg: "jpeg", svg: "svg+xml" };

/** Opens what was chosen: a zip, zips inside it as Notion makes them, or files as they are. */
export async function openImport(chosen: readonly File[]): Promise<Opened> {
  const files: ImportFile[] = [];
  const pictures = new Map<string, () => Promise<Blob>>();
  let size = 0;
  const count = (bytes: number) => {
    size += bytes;
    if (size > most) throw tooMuch();
  };
  const add = (path: string, bytes: Uint8Array) => {
    if (words.test(path)) files.push({ path, text: strFromU8(bytes) });
    else {
      files.push({ path });
      if (isImportPicture(path)) {
        const end = (path.split(".").pop() as string).toLowerCase();
        const type = `image/${kinds[end] ?? end}`;
        pictures.set(path, async () => new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
      }
    }
  };
  const unpack = (bytes: Uint8Array, depth = 0) => {
    const others: string[] = [];
    const inside = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (name.endsWith("/")) return false;
        const wanted = words.test(name) || isImportPicture(name) || /\.zip$/i.test(name);
        if (wanted) count(originalSize);
        else others.push(name);
        return wanted;
      },
    });
    for (const [path, content] of Object.entries(inside))
      if (/\.zip$/i.test(path) && depth < 2) unpack(content, depth + 1);
      else add(path, content);
    for (const path of others) files.push({ path });
  };
  for (const file of chosen) {
    const path = file.webkitRelativePath || file.name;
    if (/\.zip$/i.test(file.name)) {
      count(file.size);
      try {
        unpack(new Uint8Array(await file.arrayBuffer()));
      } catch (error) {
        if (size > most) throw error;
        throw new Error(`${file.name} can’t be opened. Export it again, then choose the new file.`);
      }
    } else if (words.test(path)) {
      count(file.size);
      files.push({ path, text: await file.text() });
    } else {
      files.push({ path });
      if (isImportPicture(path)) pictures.set(path, async () => file);
    }
  }
  return {
    files,
    picture: async (path) => {
      const read = pictures.get(path);
      const [made] = read ? await picturesFrom([await read()]) : [];
      if (!made) throw new Error("That picture can’t be read.");
      return made;
    },
  };
}

/** The browser's file window, for a zip and files or for a whole folder. */
export const chooseImport = (folder: boolean) =>
  new Promise<File[]>((done) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    if (folder) input.webkitdirectory = true;
    else input.accept = ".zip,.md,.markdown,.csv";
    input.oncancel = () => done([]);
    input.onchange = () => done([...(input.files ?? [])]);
    input.click();
  });
