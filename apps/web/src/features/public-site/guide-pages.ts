/** Former per-workspace guide pages. Each now redirects to its chapter of the one guide. */
export const legacyGuideChapters = ["today", "mail", "tasks", "calendar", "finances", "agents"];
export const legacyGuideSlugs = legacyGuideChapters.map((chapter) => `docs/${chapter}`);
export const guideSlugs = ["docs", ...legacyGuideSlugs];

export type GuideChapter = { id: string; label: string; html: string };

function sectionId(chapter: string, heading: string) {
  const slug = heading
    .toLowerCase()
    .replace(/(?:&[a-z]+;|[^a-z0-9])+/g, "-")
    .replace(/^-|-$/g, "");
  return `${chapter}-${slug}`;
}

/** Splits repository-owned guide HTML on its chapter markers and gives every section an anchor. */
export function guideChapters(content: string): GuideChapter[] {
  const parts = content.split(/<!-- chapter:([a-z-]+):([^>]+?) -->/);
  const chapters: GuideChapter[] = [];
  for (let index = 1; index < parts.length; index += 3) {
    const id = parts[index] as string;
    chapters.push({
      id,
      label: parts[index + 1] as string,
      html: (parts[index + 2] as string)
        .replace(/<h2>[^<]+<\/h2>/, "")
        .replace(/<h3>([^<]+)<\/h3>/g, (_, heading: string) => {
          return `<h3 id="${sectionId(id, heading)}">${heading}</h3>`;
        })
        .replace(/<p>/, '<p class="guide-lead">'),
    });
  }
  return chapters;
}
