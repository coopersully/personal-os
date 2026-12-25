import { SearchIcon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type AppScreen, DeviceScreen, screenSource } from "./device-screen.js";
import { GuideExample } from "./guide-examples.js";
import type { GuideChapter } from "./guide-pages.js";

export function GuideNavigation({ chapters }: { chapters: readonly GuideChapter[] }) {
  return (
    <aside className="guide-sidebar">
      <search>
        <form className="guide-search" hidden>
          <label className="sr-only" htmlFor="guide-search-input">
            Search the guide
          </label>
          <SearchIcon aria-hidden="true" />
          <input
            id="guide-search-input"
            type="search"
            placeholder="Search the guide"
            autoComplete="off"
            spellCheck={false}
            aria-controls="guide-search-results"
          />
          <span className="guide-search__key" aria-hidden="true">
            /
          </span>
        </form>
      </search>
      <p className="sr-only" role="status" data-guide-search-status />
      <ol id="guide-search-results" className="guide-results" hidden />
      <nav aria-label="Guide contents" className="guide-contents">
        <ol>
          {chapters.map(({ id, label }) => (
            <li key={id}>
              <a href={`#${id}`}>{label}</a>
            </li>
          ))}
        </ol>
      </nav>
    </aside>
  );
}
/** Chapters without a worked example still show their screen. */
const captions = {
  today: "The day in a sentence, the letters that need a reply, and the tasks left.",
  agents: "What each agent did overnight, and the one thing left to answer.",
} as const;

const examples = {
  mail: {
    caption: "The one letter that needs you on top, and everyone you’re waiting on under it.",
    title: "The venue is confirmed",
    manual: "Open the conversation, check the booking details, and write your reply.",
    agent: "Prepare a thank-you draft. Leave the recipient and final wording for review.",
  },
  tasks: {
    caption: "What’s left today, in order, with what’s already done above it.",
    title: "Send the final guest list",
    manual: "Add the task to the premiere project and complete it after sending the list.",
    agent: "Identify remaining tasks and suggest a sequence without changing existing deadlines.",
  },
  calendar: {
    caption: "The next event with when to leave, then the rest of the day.",
    title: "Make time for the final edit",
    manual: "Inspect the week and create an event in a writable calendar.",
    agent: "Compare free time with existing events and preview a focus block before creating it.",
  },
  finances: {
    caption: "What’s left to spend by payday, with the bills on the way.",
    title: "Review the production budget",
    manual: "Check transaction categories and review the exact proposed plan before approval.",
    agent: "Flag ambiguous expenses and prepare a budget proposal with its assumptions.",
  },
} as const;
type GuideWorkspace = keyof typeof examples;
type GuideVisualKind = "screenshot" | "manual" | "agent";

function GuideScreenshot({ screen, caption }: { screen: AppScreen; caption: string }) {
  return (
    <figure className="public-guide-screenshot">
      <a href={screenSource(screen)} aria-label={`Open the full-size ${screen} screenshot`}>
        <DeviceScreen screen={screen} alt={caption} />
      </a>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export function GuideVisuals({ workspace, kind }: { workspace: string; kind: GuideVisualKind }) {
  if (kind === "screenshot" && workspace in captions) {
    const screen = workspace as keyof typeof captions;
    return <GuideScreenshot screen={screen} caption={captions[screen]} />;
  }
  if (!(workspace in examples)) return null;
  const key = workspace as GuideWorkspace;
  const example = examples[key];
  if (kind === "screenshot") return <GuideScreenshot screen={key} caption={example.caption} />;
  return (
    <Card className="public-guide-example">
      <CardHeader>
        <CardDescription>
          Example · {kind === "manual" ? "you, directly" : "with an agent"}
        </CardDescription>
        <CardTitle>{example.title}</CardTitle>
      </CardHeader>
      <CardContent>
        <GuideExample workspace={key} kind={kind} />
      </CardContent>
    </Card>
  );
}

function GuideProse({ html }: { html: string }) {
  return (
    <>
      {html.split(/<!-- guide:(screenshot|manual|agent):([a-z]+) -->/).map((part, index, parts) => {
        if (index % 3 === 2) return null;
        if (index % 3 === 1)
          return (
            <GuideVisuals
              key={`${part}-${parts[index + 1]}`}
              kind={part as GuideVisualKind}
              workspace={parts[index + 1] as string}
            />
          );
        if (!part.trim()) return null;
        return (
          <div
            key={part}
            className="public-prose public-editorial-prose"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: build-time repository-owned guide content only.
            dangerouslySetInnerHTML={{ __html: part }}
          />
        );
      })}
    </>
  );
}

/** One continuous guide: every chapter is a numbered, linkable section of the same page. */
export function GuideChapters({ chapters }: { chapters: readonly GuideChapter[] }) {
  return (
    <div className="guide-chapters">
      {chapters.map(({ id, label, html }, index) => (
        <section key={id} id={id} className="guide-chapter" aria-labelledby={`${id}-heading`}>
          <header className="guide-chapter__head">
            <span className="site-label" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h2 id={`${id}-heading`}>
              <a href={`#${id}`}>{label}</a>
            </h2>
          </header>
          <div className="public-guide-walkthrough">
            <GuideProse html={html} />
          </div>
        </section>
      ))}
    </div>
  );
}

/** Editorial pages without chapters render their reviewed HTML as one block. */
export function GuideContent({ content }: { content: string }) {
  return (
    <div className="public-guide-walkthrough">
      <GuideProse html={content} />
    </div>
  );
}
