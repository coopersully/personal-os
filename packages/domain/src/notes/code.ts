import type { NoteBlock } from "./blocks.js";

/** The languages a page can run, by every name people write on a code fence. */
const runs = {
  html: "html",
  htm: "html",
  css: "css",
  js: "js",
  javascript: "js",
  mjs: "js",
  jsx: "jsx",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
} as const;
export type RunnableLanguage = (typeof runs)[keyof typeof runs];
export const runnableLanguage = (language: string): RunnableLanguage | null =>
  runs[language.toLowerCase() as keyof typeof runs] ?? null;

export type NoteExample = { language: RunnableLanguage; text: string }[];
type CodeBlock = Extract<NoteBlock, { type: "code" }>;

/**
 * The runnable example each code block belongs to. HTML, CSS and script blocks that follow each
 * other are one example; the last one carries its Run button.
 */
export function noteExamples(blocks: readonly NoteBlock[]): Map<string, NoteExample> {
  const found = new Map<string, NoteExample>();
  let group: CodeBlock[] = [];
  const end = () => {
    const last = group.at(-1);
    if (last && group.some(({ text }) => text.trim()))
      found.set(
        last.id,
        group.map(({ language, text }) => ({
          language: runnableLanguage(language) as RunnableLanguage,
          text,
        })),
      );
    group = [];
  };
  for (const block of blocks) {
    if (block.type !== "code" || !runnableLanguage(block.language)) end();
    else {
      // A second page of HTML starts its own example.
      if (runnableLanguage(block.language) === "html" && group.length) end();
      group.push(block);
    }
  }
  end();
  return found;
}

export const exampleHasScript = (example: NoteExample) =>
  example.some(({ language, text }) =>
    language === "html" ? /<script\b|\son\w+\s*=/i.test(text) : language !== "css",
  );
