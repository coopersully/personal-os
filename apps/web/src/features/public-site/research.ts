// Design research essays, published from the Markdown in docs/design/research. The public
// generator reads the files and content/public/research.json; everything here is pure so the
// same rules render the pages, the hub and the tests.

/** Where the essays live in the repository, and where a link the site does not serve goes. */
export const researchSourceDirectory = "docs/design/research";
const repositoryUrl = "https://github.com/coopersully/personal-os";

export type ResearchArticle = {
  slug: string;
  /** Position in the series, from the research README when it lists the essay. */
  number: number | null;
  title: string;
  summary: string;
  /** The summary is the essay's own opening paragraph, so the page does not repeat it. */
  summaryInBody: boolean;
  /** Who the essay reads, such as "Dieter Rams", from the research README. */
  sources: string | null;
  minutes: number;
  /** The essay body: its title and the repository status list removed. */
  markdown: string;
  headings: { id: string; text: string }[];
};

export type ResearchSeriesEntry = {
  number: number;
  title: string;
  file: string | null;
  sources: string;
};

/** Plain text of a line of Markdown: links keep their words, emphasis and code marks go. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** GitHub's heading anchors, so a link such as `#the-thesis` in an essay keeps working. */
export function headingId(text: string): string {
  return plainText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

function firstSentences(text: string, limit = 220): string {
  const sentences = (
    text.match(/(?:[^.!?]|[.!?](?!["'”’)]*(?:\s|$)))+[.!?]+["'”’)]*(?=\s|$)|\S[\s\S]*$/g) ?? [text]
  ).map((sentence) => sentence.trim());
  let summary = "";
  for (const sentence of sentences) {
    const next = summary ? `${summary} ${sentence}` : sentence;
    if (summary && next.length > limit) break;
    summary = next;
  }
  return summary;
}

function paragraphAfter(lines: string[], start: number): string {
  const paragraph: string[] = [];
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index] as string;
    if (!line.trim()) {
      if (paragraph.length) break;
      continue;
    }
    if (/^(#|>|\||[-*] |\d+\. |```)/.test(line)) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(line.trim());
  }
  return paragraph.join(" ");
}

/**
 * Reads one essay. The title is its first `# ` heading. The list of `- Key: value` lines under
 * it is repository bookkeeping (status, audience, related docs) and stays off the page. The
 * summary is the list's Thesis when it has one, else the first paragraph of a thesis section,
 * else the first paragraph.
 */
export function parseResearchEssay(
  slug: string,
  source: string,
): Omit<ResearchArticle, "number" | "sources"> {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const titleAt = lines.findIndex((line) => /^# \S/.test(line));
  if (titleAt < 0) throw new Error(`Research essay ${slug} has no "# " title.`);
  const title = plainText((lines[titleAt] as string).slice(2));
  let index = titleAt + 1;
  while (index < lines.length && !lines[index]?.trim()) index += 1;
  const metadata = new Map<string, string>();
  let key: string | null = null;
  for (; index < lines.length; index += 1) {
    const line = lines[index] as string;
    const entry = line.match(/^- ([A-Z][\w ]*?):\s*(.*)$/);
    if (entry) {
      key = (entry[1] as string).toLowerCase();
      metadata.set(key, entry[2] as string);
    } else if (key && /^\s+\S/.test(line)) {
      metadata.set(key, `${metadata.get(key)} ${line.trim()}`);
    } else break;
  }
  const body = lines.slice(index);
  const thesisAt = body.findIndex((line) => /^#{2,3} (the )?thesis\b/i.test(line));
  const lead =
    metadata.get("thesis") ??
    (thesisAt >= 0 ? paragraphAfter(body, thesisAt + 1) : paragraphAfter(body, 0));
  const markdown = body.join("\n").trim();
  const words = plainText(markdown).split(" ").length;
  const headings: { id: string; text: string }[] = [];
  let fenced = false;
  for (const line of body) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = !fenced && line.match(/^## (.+)$/);
    if (heading)
      headings.push({ id: headingId(heading[1] as string), text: plainText(heading[1] as string) });
  }
  return {
    slug,
    title,
    summary: firstSentences(plainText(lead)),
    summaryInBody: !metadata.has("thesis"),
    minutes: Math.max(1, Math.round(words / 230)),
    markdown,
    headings,
  };
}

/** The series table in the research README: number, essay, sources, question, state. */
export function parseResearchSeries(readme: string): ResearchSeriesEntry[] {
  const entries: ResearchSeriesEntry[] = [];
  for (const line of readme.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const number = Number(cells[1]);
    if (!line.startsWith("|") || !Number.isInteger(number) || number < 1) continue;
    const essay = cells[2] ?? "";
    const file = essay.match(/\]\(\.?\/?([\w-]+)\.md\)/)?.[1] ?? null;
    entries.push({ number, title: plainText(essay), file, sources: plainText(cells[3] ?? "") });
  }
  return entries;
}

function seriesEntry(
  series: readonly ResearchSeriesEntry[],
  slug: string,
  title: string,
): ResearchSeriesEntry | undefined {
  const lower = title.toLowerCase();
  return (
    series.find((entry) => entry.file === slug) ??
    series.find((entry) => entry.title && lower.startsWith(entry.title.toLowerCase()))
  );
}

/** The published essays in the order research.json lists them, with their series details. */
export function researchArticles(
  published: readonly string[],
  read: (slug: string) => string,
  readme: string | null,
): ResearchArticle[] {
  const series = readme ? parseResearchSeries(readme) : [];
  const seen = new Set<string>();
  return published.map((slug) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug === "readme")
      throw new Error(`Research essay names are lowercase file names: ${slug}`);
    if (seen.has(slug)) throw new Error(`Research essay ${slug} is listed twice.`);
    seen.add(slug);
    const essay = parseResearchEssay(slug, read(slug));
    const entry = seriesEntry(series, slug, essay.title);
    return { ...essay, number: entry?.number ?? null, sources: entry?.sources || null };
  });
}

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * Where a link or image in an essay points on the public site. Another published essay and the
 * series README stay on the site; any other repository path opens on GitHub, where the
 * repository is public.
 */
export function researchHref(
  href: string,
  published: ReadonlySet<string>,
  kind: "link" | "image" = "link",
): string {
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href) || href.startsWith("/")) return href;
  const [path = "", hash] = href.split("#");
  const resolved = normalize(`${researchSourceDirectory}/${path}`);
  const anchor = hash ? `#${hash}` : "";
  const essay = resolved.match(new RegExp(`^${researchSourceDirectory}/([\\w-]+)\\.md$`))?.[1];
  if (essay && published.has(essay)) return `/docs/research/${essay}/${anchor}`;
  if (resolved === `${researchSourceDirectory}/README.md` || resolved === researchSourceDirectory)
    return "/docs/#research";
  if (kind === "image") return `${repositoryUrl}/raw/main/${resolved}`;
  const view = path.endsWith("/") || !/\.[a-z0-9]+$/i.test(resolved) ? "tree" : "blob";
  return `${repositoryUrl}/${view}/main/${resolved}${anchor}`;
}
