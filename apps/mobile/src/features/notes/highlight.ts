import { runnableLanguage } from "@personal-os/domain";

/** How a piece of code is colored. Color only helps the eye, so an unknown language still reads. */
export type CodeTone = "comment" | "string" | "keyword" | "number" | "name";
export type CodeSpan = { text: string; tone?: CodeTone };
type Rule = readonly [CodeTone, RegExp];

const words = (list: string, flags = "y") =>
  new RegExp(`(?:${list.split(" ").join("|")})(?![\\w$-])`, flags);
const string = /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/y;
const number = /(?:0x[\da-f]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)[a-z%]*/iy;

const script: Rule[] = [
  ["comment", /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
  ["string", /`(?:\\.|[^`\\])*`?/y],
  ["string", string],
  [
    "keyword",
    words(
      "abstract any as async await boolean break case catch class const continue debugger default delete do else enum export extends false finally for from function if implements import in instanceof interface keyof let namespace never new null number object of private protected public readonly return satisfies set static string super switch this throw true try type typeof undefined unknown var void while with yield",
    ),
  ],
  ["number", number],
  ["name", /[A-Za-z_$][\w$]*(?=\s*\()/y],
];
const css: Rule[] = [
  ["comment", /\/\*[\s\S]*?(?:\*\/|$)/y],
  ["string", string],
  ["keyword", /@[\w-]+|!important/y],
  ["name", /-{0,2}[A-Za-z][\w-]*(?=\s*:[^:{}]*(?:[;}]|$))/y],
  ["number", /#[\da-f]{3,8}\b/iy],
  ["number", number],
];
const markup: Rule[] = [
  ["comment", /<!--[\s\S]*?(?:-->|$)/y],
  ["keyword", /<\/?[A-Za-z][\w:-]*|\/?>|<!doctype[^>]*>/iy],
  ["name", /[A-Za-z_:@][\w:.-]*(?==)/y],
  ["string", string],
];
/** Shell, Python, SQL, YAML and the rest share comments, strings, numbers and common words. */
const other: Rule[] = [
  ["comment", /(?:#|--|\/\/)[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
  ["string", string],
  [
    "keyword",
    words(
      "and as async await begin break case class const continue create def delete do done echo elif else end enum esac except export false fi final fn for from func function if impl import in insert into is join lambda let limit match mod mut new nil none not null on or order pass private pub public return select self set static struct switch table then this throw true try type update use values var void where while with yield",
      "iy",
    ),
  ],
  ["number", number],
];
const word = /[\w$-]/;

function scan(source: string, rules: readonly Rule[]): CodeSpan[] {
  const spans: CodeSpan[] = [];
  let plain = "";
  const flush = () => {
    if (plain) spans.push({ text: plain });
    plain = "";
  };
  for (let at = 0; at < source.length; ) {
    // A word or a number starts only where one can.
    const inside = word.test(source[at] as string) && word.test(source[at - 1] ?? " ");
    const found = rules.find(([, rule]) => {
      rule.lastIndex = at;
      return !inside && rule.test(source) && rule.lastIndex > at;
    });
    if (!found) {
      plain += source[at];
      at += 1;
      continue;
    }
    flush();
    spans.push({ text: source.slice(at, found[1].lastIndex), tone: found[0] });
    at = found[1].lastIndex;
  }
  flush();
  return spans;
}

/** HTML with the styles and scripts inside it in their own colors. */
function scanHtml(source: string): CodeSpan[] {
  const spans: CodeSpan[] = [];
  const inner = /(<(style|script)\b[^>]*>)([\s\S]*?)(?=<\/\2\s*>|$)/gi;
  let from = 0;
  for (const match of source.matchAll(inner)) {
    const start = match.index + (match[1] as string).length;
    spans.push(...scan(source.slice(from, start), markup));
    from = start + (match[3] as string).length;
    spans.push(
      ...scan(source.slice(start, from), match[2]?.toLowerCase() === "style" ? css : script),
    );
  }
  return [...spans, ...scan(source.slice(from), markup)];
}

/** Past this, coloring would slow typing, so the code stays plain. */
const longest = 12_000;
const plainLanguages = new Set(["", "text", "txt", "plain", "md", "markdown"]);

export function highlight(source: string, language: string): CodeSpan[] {
  const name = language.toLowerCase();
  if (source.length > longest || plainLanguages.has(name)) return [{ text: source }];
  switch (runnableLanguage(name)) {
    case "html":
      return scanHtml(source);
    case "css":
      return scan(source, css);
    case "js":
    case "ts":
      return scan(source, script);
  }
  if (["jsx", "tsx", "json", "java", "c", "cpp", "go", "swift", "kotlin"].includes(name))
    return scan(source, script);
  if (["xml", "svg", "vue"].includes(name)) return scanHtml(source);
  if (["scss", "less"].includes(name)) return scan(source, css);
  return scan(source, other);
}

/** The languages the menu offers. A fence can name any other. */
export const codeLanguages = [
  { value: "", label: "Plain text" },
  { value: "html", label: "HTML" },
  { value: "css", label: "CSS" },
  { value: "js", label: "JavaScript" },
  { value: "ts", label: "TypeScript" },
  { value: "json", label: "JSON" },
  { value: "python", label: "Python" },
  { value: "sql", label: "SQL" },
  { value: "bash", label: "Shell" },
  { value: "md", label: "Markdown" },
] as const;
export const languageName = (language: string) => {
  const known = runnableLanguage(language) ?? language.toLowerCase();
  return codeLanguages.find(({ value }) => value === known)?.label ?? language;
};
