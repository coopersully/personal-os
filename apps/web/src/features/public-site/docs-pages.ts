import { headingId, plainText as headingWords } from "./research.js";

/** A page of the public docs. Its words are in `content/public/docs/<slug>.md`. */
export type DocsPage = {
  slug: string;
  label: string;
  /** One line for the docs front page. */
  about: string;
  /** Words people search for that the page itself may not use. */
  keywords?: string;
};

export type DocsGroup = { id: string; title: string; intro: string; pages: readonly DocsPage[] };

/** Every docs page in reading order. Previous, next, the contents and the sitemap follow it. */
export const docsGroups: readonly DocsGroup[] = [
  {
    id: "getting-started",
    title: "Start",
    intro: "What nohmi is, and how to have it working.",
    pages: [
      {
        slug: "why",
        label: "Why nohmi is different",
        about: "What makes it unlike a pile of apps.",
        keywords: "advantages benefits unique compare comparison alternative versus features",
      },
      {
        slug: "install",
        label: "Install nohmi",
        about: "On the web, a Mac or an iPhone.",
        keywords:
          "download dmg testflight app store windows linux pwa desktop intel silicon ios macos",
      },
      {
        slug: "setup",
        label: "Set up nohmi",
        about: "What setup asks, and why.",
        keywords: "onboarding invite invitation code sign up signup create account password start",
      },
      {
        slug: "decisions",
        label: "How nohmi asks",
        about: "One yes or no at a time.",
        keywords: "question approve undo skip card stack",
      },
      {
        slug: "navigate",
        label: "Get around",
        about: "Switching, searching and the gestures.",
        keywords: "navigation swipe menu dark mode theme refresh appearance icon",
      },
    ],
  },
  {
    id: "workspaces",
    title: "Workspaces",
    intro: "Each one answers a question first, and works by hand.",
    pages: [
      {
        slug: "today",
        label: "Today",
        about: "The day in a sentence, and what needs you.",
        keywords: "briefing morning weather home dashboard",
      },
      {
        slug: "mail",
        label: "Mail",
        about: "The letter that needs you on top, the rest filed.",
        keywords:
          "email gmail icloud imap archive spam newsletter unsubscribe send reply draft inbox",
      },
      {
        slug: "tasks",
        label: "Tasks",
        about: "A list that ends, with habits and goals.",
        keywords: "todo to-do reminder project list template share repeat recurring deadline",
      },
      {
        slug: "calendar",
        label: "Calendar",
        about: "What is next, and where the free time is.",
        keywords: "event meeting google icloud schedule invite availability block",
      },
      {
        slug: "finances",
        label: "Finances",
        about: "Am I okay, and what is left to spend.",
        keywords:
          "money bank plaid budget bill subscription net worth spending transaction credit card refund",
      },
      {
        slug: "notes",
        label: "Notes",
        about: "Pages that hold the real task, event or email.",
        keywords: "notion obsidian markdown wiki page import database collection write document",
      },
    ],
  },
  {
    id: "your-agents",
    title: "Agents",
    intro: "Bring the AI you already use, and decide what it may do.",
    pages: [
      {
        slug: "agents",
        label: "Connect an agent",
        about: "Claude, ChatGPT, Codex and others.",
        keywords: "ai mcp connector openai anthropic claude code assistant url address",
      },
      {
        slug: "access",
        label: "Access and permissions",
        about: "Off, Read or Change, for each workspace.",
        keywords: "scope revoke disconnect allow privacy control",
      },
      {
        slug: "upkeep",
        label: "Upkeep and automations",
        about: "Agents that keep a workspace tidy on a schedule.",
        keywords: "automation schedule coordinator routine cron run chat agent",
      },
      {
        slug: "memory",
        label: "Memory",
        about: "What nohmi knows about you, and how to correct it.",
        keywords: "remember forget knowledge preferences personal context",
      },
    ],
  },
  {
    id: "everyday",
    title: "Everyday",
    intro: "The parts that reach you outside the app.",
    pages: [
      {
        slug: "rituals",
        label: "Rituals",
        about: "A short checklist for each end of the day.",
        keywords: "morning evening routine checklist live activity lock screen",
      },
      {
        slug: "widgets",
        label: "Widgets and Siri",
        about: "See how things are without opening nohmi.",
        keywords: "home screen lock screen shortcut voice menu bar",
      },
      {
        slug: "notifications",
        label: "Notifications",
        about: "What reaches you, and when it waits.",
        keywords: "alert push quiet hours do not disturb mute",
      },
      {
        slug: "texting",
        label: "Texting",
        about: "Answer questions by text.",
        keywords: "sms phone number stop message",
      },
      {
        slug: "devices",
        label: "Your computers",
        about: "How full they are, and whether they are well.",
        keywords: "mac pc computer disk space wake restart update backup",
      },
      {
        slug: "cloud-storage",
        label: "Cloud storage",
        about: "What is full, and what it costs.",
        keywords: "icloud google drive files space full trash",
      },
    ],
  },
  {
    id: "reference",
    title: "Reference",
    intro: "Look something up, or get unstuck.",
    pages: [
      {
        slug: "help",
        label: "When something is off",
        about: "The usual problems and their fixes.",
        keywords: "troubleshooting problem broken error bug fix support not working sync",
      },
      {
        slug: "shortcuts",
        label: "Keyboard shortcuts",
        about: "Every key in Mail, Notes and the Mac app.",
        keywords: "hotkey keys keyboard",
      },
      {
        slug: "your-data",
        label: "Your data",
        about: "What is kept, and how to take or delete it.",
        keywords: "privacy export delete account gdpr backup",
      },
      {
        slug: "glossary",
        label: "Glossary",
        about: "One word for each idea.",
        keywords: "definition meaning terms words",
      },
    ],
  },
  {
    id: "technical-spec",
    title: "Technical spec",
    intro: "How nohmi is built, what each part promises, and how to run it yourself.",
    pages: [
      {
        slug: "architecture",
        label: "Architecture",
        about: "One API, several thin clients.",
        keywords: "stack typescript hono expo tauri postgres monorepo how it works sync",
      },
      {
        slug: "data-model",
        label: "Data model",
        about: "Who owns each record, and how it changes.",
        keywords: "schema database revision conflict records blocks",
      },
      {
        slug: "mcp",
        label: "MCP reference",
        about: "Endpoints, tools, scopes and errors.",
        keywords: "api tools oauth endpoint developer stdio rate limit token",
      },
      {
        slug: "security",
        label: "Security",
        about: "What is protected, how, and what is not.",
        keywords: "encryption hash aes scrypt vulnerability prompt injection audit",
      },
      {
        slug: "self-hosting",
        label: "Run it yourself",
        about: "Your computer, your database.",
        keywords:
          "self host selfhosted docker install server local development open source license agpl",
      },
    ],
  },
];

export const docsPages: readonly (DocsPage & { group: DocsGroup })[] = docsGroups.flatMap((group) =>
  group.pages.map((page) => ({ ...page, group })),
);

export const docsPagePaths = docsPages.map(({ slug }) => `docs/${slug}`);

/** The one long guide these pages replaced. Its address stays, and forwards to them. */
export const formerGuidePath = "docs/guide";

/** Chapters of the former guide whose page has another name. */
export const formerChapters: Readonly<Record<string, string>> = {
  start: "setup",
  asks: "decisions",
  devices: "install",
  data: "your-data",
};

/** Every chapter of the former guide with the page that replaced it. */
export const chapterPages: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    ["today", "rituals", "mail", "tasks", "calendar", "finances", "agents", "upkeep"].map(
      (chapter) => [chapter, chapter],
    ),
  ),
  memory: "memory",
  texting: "texting",
  help: "help",
  ...formerChapters,
};

const withAgent = (workspace: string) => ({
  [`${workspace}-what-upkeep-does`]: `${workspace}/#with-an-agent`,
  [`${workspace}-what-it-asks-you`]: `${workspace}/#with-an-agent`,
});

/** Sections of the former guide that are now on another page, or under another heading. */
export const movedSections: Readonly<Record<string, string>> = {
  "start-set-up-in-three-steps": "setup/#three-steps",
  "start-get-around": "navigate/",
  "asks-undo-and-skip": "decisions/#what-happens-after-you-answer",
  "rituals-ritual-or-habit": "rituals/#ritual-habit-or-automation",
  ...withAgent("mail"),
  ...withAgent("tasks"),
  ...withAgent("calendar"),
  ...withAgent("finances"),
  "finances-good-to-know": "finances/#how-the-numbers-work",
  "agents-off-read-or-change": "access/#off-read-or-change",
  "agents-what-still-asks-you": "access/#what-still-asks-you",
  "agents-what-only-you-can-do": "access/#what-only-you-can-do",
  "agents-see-what-it-did": "access/#see-what-it-did",
  "devices-widgets": "widgets/",
  "devices-siri": "widgets/#ask-siri",
  "devices-when-your-iphone-is-locked": "widgets/#when-your-iphone-is-locked",
  "devices-notifications": "notifications/",
};

/** Gives headings their anchors in document order, so a repeated heading still has its own. */
export function headingAnchors() {
  const used = new Set(["content"]);
  return (text: string) => {
    const base = headingId(text) || "section";
    let id = base;
    for (let suffix = 1; used.has(id); suffix++) id = `${base}-${suffix}`;
    used.add(id);
    return id;
  };
}

export type DocsFigure = { screen: string; caption: string };
export type DocsPart =
  | { kind: "text"; markdown: string }
  | { kind: "phones"; figures: DocsFigure[] }
  | { kind: "screen"; figure: DocsFigure }
  | { kind: "diagram"; name: string };
export type DocsSource = { title: string; intro: string; parts: DocsPart[] };

function figure(value: string): DocsFigure {
  const match = value.trim().match(/^([a-z-]+): (.+)$/);
  if (!match) throw new Error(`A docs picture needs "name: caption", not "${value.trim()}".`);
  return { screen: match[1] as string, caption: match[2] as string };
}

/**
 * Reads a docs page: `# Title`, a first paragraph that introduces it, then Markdown with pictures
 * on lines of their own (`::phones`, `::screen`, `::diagram`).
 */
export function docsSource(markdown: string): DocsSource {
  const [, title, intro, body] = markdown.match(/^# (.+)\n\n(.+)\n\n([\s\S]+)$/) ?? [];
  if (!title || !intro || !body) throw new Error("A docs page starts with a title and one line.");
  const parts = body.split(/^(::.+)$/m).flatMap((part): DocsPart[] => {
    if (!part.trim()) return [];
    const [, kind, value] = part.match(/^::([a-z]+) (.+)$/) ?? [];
    if (!kind || !value) return [{ kind: "text", markdown: part }];
    if (kind === "phones") return [{ kind, figures: value.split(" | ").map(figure) }];
    if (kind === "screen") return [{ kind, figure: figure(value) }];
    if (kind === "diagram") return [{ kind, name: value.trim() }];
    throw new Error(`Unknown docs picture: ${kind}.`);
  });
  return { title, intro, parts };
}

/** Markdown as plain words, for search. */
export function searchText(markdown: string): string {
  return markdown
    .replace(/^```.*$/gm, "")
    .replace(/^\|[ :|-]+\|$/gm, "")
    .replace(/!?\[((?:\\.|[^\]])*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
    .replace(/^\s*(?:#+|[-*]|\d+\.|>)\s+/gm, "")
    .replace(/\*\*|`|~~/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/^\|[ \t]*/gm, "")
    .replace(/[ \t]*\|[ \t]*$/gm, ".")
    .replace(/[ \t]*\|[ \t]*/g, ": ")
    .replace(/\s+/g, " ")
    .trim();
}

/** One place search can take you: a page, or a section of one. */
export type SearchEntry = {
  /** Where it is. */
  u: string;
  /** The page. */
  p: string;
  /** The section, when it isn’t the top of the page. */
  h?: string;
  /** The words there. */
  t: string;
  /** More words to find it by. */
  k?: string | undefined;
  /** The shelf it is on. */
  g: string;
  /** Background reading, which comes after the guides. */
  r?: 1;
};

/** Splits Markdown into the sections search can open. `text` precedes the first heading. */
export function searchSections(markdown: string) {
  const anchor = headingAnchors();
  const sections: { level: number; id?: string; heading?: string; lines: string[] }[] = [
    { level: 1, lines: [] },
  ];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : line.match(/^(#{2,3}) (.+)$/);
    if (heading) {
      const text = headingWords(heading[2] as string);
      sections.push({ level: heading[1]?.length ?? 2, id: anchor(text), heading: text, lines: [] });
    } else if (!line.startsWith("::")) sections.at(-1)?.lines.push(line);
  }
  return sections.map(({ lines, ...section }) => ({
    ...section,
    text: searchText(lines.join("\n")),
  }));
}
