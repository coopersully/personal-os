import { SearchIcon } from "@/components/icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeviceScreen } from "./device-screen.js";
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
const examples = {
  mail: {
    image: "mail-premiere.jpg",
    caption: "A confirmed venue booking, its conversation, and your reply in one view.",
    title: "The venue is confirmed",
    manual: "Open the conversation, check the booking details, and write your reply.",
    agent: "Prepare a thank-you draft. Leave the recipient and final wording for review.",
  },
  tasks: {
    image: "tasks-premiere.jpg",
    caption: "A premiere checklist keeps completed work and the remaining next steps together.",
    title: "Send the final guest list",
    manual: "Add the task to the premiere project and complete it after sending the list.",
    agent: "Identify remaining tasks and suggest a sequence without changing existing deadlines.",
  },
  calendar: {
    image: "calendar-premiere.jpg",
    caption: "Production sessions, opening night, and time with the crew share the same week.",
    title: "Make time for the final edit",
    manual: "Inspect the week and create an event in a writable calendar.",
    agent: "Compare free time with existing events and preview a focus block before creating it.",
  },
  finances: {
    image: "finances-premiere.jpg",
    caption: "Inspect the grant, production costs, and settled expenses as individual records.",
    title: "Review the production budget",
    manual: "Check transaction categories and review the exact proposed plan before approval.",
    agent: "Flag ambiguous expenses and prepare a budget proposal with its assumptions.",
  },
} as const;
type GuideWorkspace = keyof typeof examples;
type GuideVisualKind = "screenshot" | "manual" | "agent";

export function GuideVisuals({ workspace, kind }: { workspace: string; kind: GuideVisualKind }) {
  if (!(workspace in examples)) return null;
  const key = workspace as GuideWorkspace;
  const example = examples[key];
  if (kind === "screenshot")
    return (
      <figure className={`public-guide-screenshot public-guide-screenshot--${key}`}>
        <a
          href={`/brand/devices/${example.image}`}
          aria-label={`Open the full-size ${key} screenshot`}
        >
          <DeviceScreen workspace={key} alt={example.caption} />
        </a>
        <figcaption>{example.caption}</figcaption>
      </figure>
    );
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
