import type { PersonalOsApiClient } from "@personal-os/api-client";
import { type ImportedPage, type NoteImport, noteImageHref } from "@personal-os/domain";
import { plainReason } from "../../lib/plain-reason";
import type { Chosen } from "./pictures";

/** What an import is doing. It outlives its page, so the person can go on working. */
export type ImportState =
  | { at: "idle" }
  | { at: "reading" }
  | { at: "ready"; plan: NoteImport; go: (hidden: boolean) => void }
  | { at: "running"; plan: NoteImport; done: number }
  | { at: "stopped"; plan: NoteImport; done: number; reason: string; go: () => void }
  | { at: "done"; plan: NoteImport; missed: Missed };
/** What could not come along, by name, so nothing goes missing unsaid. */
export type Missed = {
  /** Pages that came with their title alone. */
  pages: string[];
  /** Rows that came without the values of their fields. */
  fields: string[];
  pictures: number;
  /** Pictures Notes had no room for. */
  noRoom: number;
};

const statusOf = (error: unknown) => (error as { status?: number } | null)?.status ?? 0;
/** nohmi has read it and says no. Sending it again would get the same answer. */
const refused = (error: unknown) => {
  const status = statusOf(error);
  return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Tries again when nohmi is busy or the connection drops for a moment. */
async function steadily<T>(
  send: () => Promise<T>,
  pause: number,
  alive: () => boolean,
): Promise<T> {
  for (let tries = 0; ; tries += 1)
    try {
      if (!alive()) throw new Error("This import has ended.");
      return await send();
    } catch (error) {
      if (!alive() || tries === 4 || refused(error) || [401, 403].includes(statusOf(error)))
        throw error;
      await wait(pause * 2 ** tries);
    }
}

/** Makes the pages of a plan, one after the other, and can go on from where it stopped. */
export function createImporter({
  api,
  picture,
  newId,
  tell,
  alive = () => true,
  pause = 2000,
}: {
  api: Pick<PersonalOsApiClient, "createNote" | "addNoteFile">;
  /** The picture at a path in the export, made small enough to keep. */
  picture: (path: string) => Promise<Chosen>;
  newId: () => string;
  tell: (state: ImportState) => void;
  /** False once it has ended, such as when the person signs out. Nothing is sent after that. */
  alive?: () => boolean;
  pause?: number;
}) {
  const missed: Missed = { pages: [], fields: [], pictures: 0, noRoom: 0 };
  /** Pictures kept already, so going on doesn't keep them twice. */
  const kept = new Map<string, string | null>();
  let done = 0;

  const sent = <T>(send: () => Promise<T>) => steadily(send, pause, alive);

  async function keep(path: string) {
    const known = kept.get(path);
    if (known !== undefined) return known;
    let href: string | null = null;
    let full = false;
    // One that can't be read here is left out. The page is worth having without it.
    const chosen = await picture(path).catch(() => null);
    if (chosen) {
      const id = newId();
      try {
        const file = await sent(() => api.addNoteFile({ id, data: chosen.data }));
        href = noteImageHref({ file: file.id, width: file.width, height: file.height });
      } catch (error) {
        if (!refused(error)) throw error;
        full = statusOf(error) === 409;
      }
    }
    if (full) missed.noRoom += 1;
    else if (!href) missed.pictures += 1;
    kept.set(path, href);
    return href;
  }
  async function make({ pictures, ...page }: ImportedPage, hidden: boolean) {
    let { markdown } = page;
    for (const { path, address, caption } of pictures) {
      const href = await keep(path);
      markdown = markdown.replace(`![${caption}](${address})`, () =>
        href ? `![${caption}](${href})` : caption,
      );
    }
    const input = { ...page, private: hidden && !page.parentId, markdown };
    const name = page.title || "Untitled";
    const accepted = async (attempt: typeof input) => {
      try {
        await sent(() => api.createNote(attempt));
        return true;
      } catch (error) {
        if (refused(error)) return false;
        throw error;
      }
    };
    if (await accepted(input)) return;
    // What the person wrote matters more than its fields.
    const valued = Object.keys(input.properties).length > 0;
    if (valued && (await accepted({ ...input, properties: {} }))) {
      missed.fields.push(name);
      return;
    }
    if (input.markdown && (await accepted({ ...input, markdown: "" }))) {
      missed.pages.push(name);
      return;
    }
    // The pages in it still need somewhere to go.
    await sent(() => api.createNote({ ...input, markdown: "", properties: {}, fields: [] }));
    missed.pages.push(name);
  }
  const run = async (plan: NoteImport, hidden: boolean): Promise<void> => {
    tell({ at: "running", plan, done });
    try {
      for (const page of plan.pages.slice(done)) {
        await make(page, hidden);
        done += 1;
        if (!alive()) return;
        tell({ at: "running", plan, done });
      }
      tell({ at: "done", plan, missed });
    } catch (error) {
      if (!alive()) return;
      const go = () => void run(plan, hidden);
      tell({ at: "stopped", plan, done, reason: plainReason(error), go });
    }
  };
  return run;
}
