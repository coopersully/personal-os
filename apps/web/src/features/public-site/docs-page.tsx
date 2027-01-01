import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { SearchIcon } from "@/components/icons";
import { DeviceFrame } from "./device-screen.js";
import { DocsDiagram } from "./docs-diagrams.js";
import {
  type DocsFigure,
  type DocsPart,
  type DocsSource,
  docsGroups,
  docsPages,
  headingAnchors,
  searchSections,
} from "./docs-pages.js";
import { PublicSiteLayout } from "./layout.js";

/** The words in rendered children. */
export function headingText(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(headingText).join("");
  if (children && typeof children === "object" && "props" in children)
    return headingText((children.props as { children?: ReactNode }).children);
  return "";
}

/** Opens search. It needs the page's script, so it stays hidden until that runs. */
export function DocsSearchButton({ large = false }: { large?: boolean }) {
  return (
    <button
      type="button"
      className={`docs-search-button${large ? " docs-search-button--large" : ""}`}
      data-docs-search
      hidden
    >
      <SearchIcon aria-hidden="true" />
      <span>Search the docs</span>
      <span className="docs-key" aria-hidden="true">
        /
      </span>
    </button>
  );
}

/** One search over every docs page, essay and policy. `content/public/docs.js` runs it. */
export function DocsSearchDialog() {
  return (
    <dialog className="docs-search" aria-label="Search the docs" data-docs-dialog>
      <form method="dialog" className="docs-search__field">
        <SearchIcon aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          enterKeyHint="search"
          aria-label="Search the docs"
          aria-expanded="false"
          aria-controls="docs-search-results"
          aria-autocomplete="list"
          placeholder="Search the docs"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit">Close</button>
      </form>
      <p className="docs-search__status" role="status" />
      <div id="docs-search-results" role="listbox" aria-label="Results" />
    </dialog>
  );
}

function DocsNavigation({ current }: { current: string }) {
  return (
    <nav aria-label="Docs" className="docs-nav">
      {docsGroups.map(({ id, title, pages }) => (
        <section key={id}>
          <h2>{title}</h2>
          <ul>
            {pages.map(({ slug, label }) => (
              <li key={slug}>
                <a href={`/docs/${slug}/`} aria-current={slug === current ? "page" : undefined}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

const imagePath = (name: string) => `/brand/docs/${name}.webp`;

/** A phone capture. They are 640 by 1391, the size of the web build on a phone. */
export function DocsPhone({ screen, alt }: { screen: string; alt: string }) {
  return (
    <DeviceFrame className="docs-phone">
      <img
        className="device-screen__capture"
        src={imagePath(screen)}
        alt={alt}
        width={640}
        height={1391}
        loading="lazy"
        decoding="async"
      />
    </DeviceFrame>
  );
}

const screenName = (screen: string) => screen.replaceAll("-", " ");

function Phones({ figures }: { figures: readonly DocsFigure[] }) {
  return (
    <div className="docs-figure docs-phones">
      {figures.map(({ screen, caption }) => (
        <figure key={screen}>
          <DocsPhone screen={screen} alt={`The ${screenName(screen)} screen on a phone`} />
          <figcaption>{caption}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function Screen({ figure: { screen, caption } }: { figure: DocsFigure }) {
  const source = imagePath(`${screen}-desktop`);
  return (
    <figure className="docs-figure docs-screen">
      <a href={source} aria-label={`Open the ${screenName(screen)} picture at full size`}>
        <img
          src={source}
          alt={`The ${screenName(screen)} screen on a computer`}
          width={1680}
          height={1050}
          loading="lazy"
          decoding="async"
        />
      </a>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** The body of a docs page. Anchors run across all its parts, in order. */
export function DocsBody({ parts }: { parts: readonly DocsPart[] }) {
  const anchor = headingAnchors();
  const heading =
    (Tag: "h2" | "h3") =>
    ({ children }: { children?: ReactNode }) => {
      const id = anchor(headingText(children));
      return (
        <Tag id={id}>
          <a href={`#${id}`}>{children}</a>
        </Tag>
      );
    };
  // Made once: a component per part would restart the anchors.
  const components: Components = {
    h2: heading("h2"),
    h3: heading("h3"),
    a: ({ href = "", children }) => (
      <a href={href} rel={/^https?:/.test(href) ? "noopener noreferrer" : undefined}>
        {children}
      </a>
    ),
    table: ({ children }) => (
      <div className="docs-table">
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div className="public-prose docs-prose">
      {parts.map((part) => {
        if (part.kind === "phones")
          return <Phones key={JSON.stringify(part)} figures={part.figures} />;
        if (part.kind === "screen")
          return <Screen key={JSON.stringify(part)} figure={part.figure} />;
        if (part.kind === "diagram") return <DocsDiagram key={part.name} name={part.name} />;
        return (
          <ReactMarkdown
            key={part.markdown}
            skipHtml
            remarkPlugins={[remarkGfm]}
            components={components}
          >
            {part.markdown}
          </ReactMarkdown>
        );
      })}
    </div>
  );
}

const workspaces = ["today", "mail", "tasks", "calendar", "finances", "notes"];

/** `/docs/<slug>/`: one docs page between the contents of the docs and the contents of the page. */
export function DocsArticle({
  slug,
  source,
  markdown,
}: {
  slug: string;
  source: DocsSource;
  markdown: string;
}) {
  const index = docsPages.findIndex((page) => page.slug === slug);
  const page = docsPages[index];
  if (!page) throw new Error(`Unlisted docs page: ${slug}.`);
  const previous = docsPages[index - 1];
  const next = docsPages[index + 1];
  const headings = searchSections(markdown).filter(({ level }) => level === 2);
  return (
    <PublicSiteLayout>
      <div
        className="public-editorial docs-page"
        data-workspace={workspaces.includes(slug) ? slug : undefined}
      >
        <div className="docs-shell">
          <aside className="docs-side">
            <DocsSearchButton />
            <DocsNavigation current={slug} />
          </aside>
          <main id="content" tabIndex={-1} className="docs-main">
            <details className="docs-menu">
              <summary>
                <span>{page.group.title}</span> {page.label}
              </summary>
              <DocsNavigation current={slug} />
            </details>
            <header className="docs-head">
              <nav aria-label="Breadcrumb">
                <ol>
                  <li>
                    <a href="/docs/">docs</a>
                  </li>
                  <li>
                    <a href={`/docs/#${page.group.id}`}>{page.group.title.toLowerCase()}</a>
                  </li>
                </ol>
              </nav>
              <h1>{source.title}</h1>
              <p>{source.intro}</p>
            </header>
            <DocsBody parts={source.parts} />
            <nav aria-label="Previous and next" className="public-research-pager">
              {previous && (
                <a href={`/docs/${previous.slug}/`} rel="prev">
                  <span className="site-label">previous</span> <span>{previous.label}</span>
                </a>
              )}
              {next && (
                <a href={`/docs/${next.slug}/`} rel="next">
                  <span className="site-label">next</span> <span>{next.label}</span>
                </a>
              )}
            </nav>
            <p className="docs-edit">
              {source.parts.some(({ kind }) => kind === "phones" || kind === "screen") &&
                "The pictures show nohmi on the web, with made-up people and numbers. "}
              Something wrong or missing? <a href="/support/">Tell us</a>, or{" "}
              <a
                href={`https://github.com/coopersully/personal-os/blob/main/apps/web/content/public/docs/${slug}.md`}
                rel="noopener noreferrer"
              >
                edit this page on GitHub
              </a>
              .
            </p>
          </main>
          {headings.length > 1 && (
            <aside className="docs-rail">
              <nav aria-label="On this page">
                <p className="site-label">on this page</p>
                <ol>
                  {headings.map(({ id, heading }) => (
                    <li key={id}>
                      <a href={`#${id}`}>{heading}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            </aside>
          )}
        </div>
      </div>
      <DocsSearchDialog />
    </PublicSiteLayout>
  );
}
