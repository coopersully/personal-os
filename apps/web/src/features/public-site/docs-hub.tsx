import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { DocsPhone, DocsSearchButton, DocsSearchDialog, headingText } from "./docs-page.js";
import { type DocsGroup, docsGroups, headingAnchors } from "./docs-pages.js";
import { PublicSiteLayout, publicContainer } from "./layout.js";
import { type ResearchArticle, researchHref } from "./research.js";

type DocumentSummary = { title: string; intro: string };

const helpLinks = [
  { href: "/about/", label: "about", description: "What nohmi is and who runs it." },
  { href: "/support/", label: "support", description: "How to reach a person." },
  { href: "/data-use/", label: "data use", description: "What an agent can read and do." },
  { href: "/privacy/", label: "privacy", description: "What we keep and why." },
  { href: "/terms/", label: "terms", description: "The agreement for using nohmi." },
  { href: "/sms/", label: "texting terms", description: "Texting consent and commands." },
];

function seriesNumber(number: number | null) {
  return number === null ? null : String(number).padStart(2, "0");
}

function articleByline(article: ResearchArticle) {
  return [article.sources, `${article.minutes} min read`].filter(Boolean).join(" · ");
}

function EditorialHero({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string | null;
  children?: ReactNode;
}) {
  return (
    <header className="public-editorial-hero">
      <div className={publicContainer}>
        <div className="public-editorial-heading">
          <p className="public-eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          {intro && <p className="public-editorial-dek">{intro}</p>}
          {children}
        </div>
      </div>
    </header>
  );
}

const tiles = [
  { slug: "today", screen: "today" },
  { slug: "mail", screen: "mail" },
  { slug: "tasks", screen: "tasks" },
  { slug: "calendar", screen: "calendar" },
  { slug: "finances", screen: "finances" },
  { slug: "notes", screen: "note" },
] as const;

const group = (id: string) => docsGroups.find((entry) => entry.id === id) as DocsGroup;

function PageLinks({ pages }: { pages: DocsGroup["pages"] }) {
  return (
    <ul className="docs-index">
      {pages.map(({ slug, label, about }) => (
        <li key={slug}>
          <a href={`/docs/${slug}/`}>
            <span>{label}</span>
            <span>{about}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** `/docs/`: search, where to start, the workspaces, every other page, then the background. */
export function DocsHub({
  eyebrow,
  title,
  intro,
  manifesto,
  articles,
}: DocumentSummary & {
  eyebrow: string;
  manifesto: DocumentSummary;
  articles: readonly ResearchArticle[];
}) {
  const start = group("getting-started");
  const workspaces = group("workspaces");
  const spec = group("technical-spec");
  return (
    <PublicSiteLayout>
      <main id="content" tabIndex={-1} className="public-editorial public-docs">
        <EditorialHero eyebrow={eyebrow} title={title} intro={intro}>
          <DocsSearchButton large />
        </EditorialHero>
        <div className="public-docs-body">
          <section aria-labelledby={start.id} className="public-docs-section">
            <h2 id={start.id}>start here</h2>
            <ol className="docs-start">
              {start.pages.map(({ slug, label, about }) => (
                <li key={slug}>
                  <a href={`/docs/${slug}/`} className="site-tile">
                    <span>{label}</span>
                    <span>{about}</span>
                  </a>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby={workspaces.id} className="public-docs-section">
            <div className="public-docs-section__intro">
              <h2 id={workspaces.id}>the workspaces</h2>
              <p>{workspaces.intro}</p>
            </div>
            <ul className="docs-workspaces">
              {tiles.map(({ slug, screen }) => {
                const page = workspaces.pages.find((entry) => entry.slug === slug);
                return (
                  <li key={slug}>
                    <a href={`/docs/${slug}/`} data-workspace={slug}>
                      <span className="docs-workspaces__words">
                        <span>{page?.label}</span>
                        <span>{page?.about}</span>
                      </span>
                      <DocsPhone screen={screen} alt="" />
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
          {["your-agents", "everyday", "reference"]
            .map(group)
            .map(({ id, title, intro, pages }) => (
              <section key={id} aria-labelledby={id} className="public-docs-section docs-shelf">
                <div className="public-docs-section__intro">
                  <h2 id={id}>{title.toLowerCase()}</h2>
                  <p>{intro}</p>
                </div>
                <PageLinks pages={pages} />
              </section>
            ))}
          <section aria-labelledby={spec.id} className="public-docs-section">
            <div className="site-tile site-tile--ink docs-spec">
              <div className="public-docs-section__intro">
                <h2 id={spec.id}>technical spec</h2>
                <p>{spec.intro}</p>
              </div>
              <PageLinks pages={spec.pages} />
            </div>
          </section>
          <section aria-labelledby="manifesto" className="public-docs-section">
            <article className="site-tile public-docs-tile">
              <p className="site-label">manifesto</p>
              <h2 id="manifesto">
                <a href="/manifesto/">why nohmi exists</a>
              </h2>
              <p>{manifesto.intro}</p>
              <a className="site-link" href="/manifesto/">
                read the manifesto
              </a>
            </article>
          </section>
          <section aria-labelledby="research" className="public-docs-section">
            <div className="public-docs-section__intro">
              <h2 id="research">design research</h2>
              <p>
                Essays on the ideas nohmi is built from: calm technology, doing less but better, and
                what it takes to trust software that acts for you.
              </p>
            </div>
            {articles.length ? (
              <ol className="public-docs-essays">
                {articles.map((article) => (
                  <li key={article.slug}>
                    <a href={`/docs/research/${article.slug}/`} className="public-docs-essay">
                      {article.number !== null && (
                        <span className="site-label">{seriesNumber(article.number)}</span>
                      )}
                      <span className="public-docs-essay__title">{article.title}</span>
                      <span className="public-docs-essay__summary">{article.summary}</span>
                      <span className="site-label">{articleByline(article)}</span>
                    </a>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="site-tile public-docs-empty">
                Essays will appear here as they’re published.
              </p>
            )}
          </section>
          <section aria-labelledby="policies" className="public-docs-section">
            <h2 id="policies">policies and help</h2>
            <ul className="public-docs-links">
              {helpLinks.map(({ href, label, description }) => (
                <li key={href}>
                  <a href={href}>{label}</a>
                  <p>{description}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
      <DocsSearchDialog />
    </PublicSiteLayout>
  );
}

/** One essay rendered from Markdown. Raw HTML in the source is dropped, never rendered. */
export function ResearchMarkdown({
  markdown,
  published,
  onHeading,
}: {
  markdown: string;
  published: ReadonlySet<string>;
  onHeading?: (heading: { id: string; text: string }) => void;
}) {
  // Both static renders (contents and body) allocate anchors in document order.
  const anchor = headingAnchors();
  return (
    <div className="public-prose public-editorial-prose public-research-prose">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          h2: ({ children }) => {
            const text = headingText(children);
            const id = anchor(text);
            onHeading?.({ id, text });
            return <h2 id={id}>{children}</h2>;
          },
          h3: ({ children }) => <h3 id={anchor(headingText(children))}>{children}</h3>,
          a: ({ href, children }) => {
            const target = researchHref(href ?? "", published);
            const external = /^https?:/.test(target);
            return (
              <a href={target} rel={external ? "noopener noreferrer" : undefined}>
                {children}
              </a>
            );
          },
          img: ({ src, alt }) => (
            <img
              src={typeof src === "string" ? researchHref(src, published, "image") : undefined}
              alt={alt ?? ""}
              loading="lazy"
            />
          ),
          table: ({ children }) => (
            <div className="public-research-table">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

/** An essay's h2s exactly as the renderer writes them, so the contents rail always lands. */
export function essayHeadings(markdown: string, published: ReadonlySet<string>) {
  const headings: { id: string; text: string }[] = [];
  renderToStaticMarkup(
    <ResearchMarkdown
      markdown={markdown}
      published={published}
      onHeading={(heading) => headings.push(heading)}
    />,
  );
  return headings;
}

/** `/docs/research/<slug>/`: a design research essay with its contents and the next essay. */
export function ResearchArticlePage({
  article,
  articles,
}: {
  article: ResearchArticle;
  articles: readonly ResearchArticle[];
}) {
  const published = new Set(articles.map(({ slug }) => slug));
  const index = articles.findIndex(({ slug }) => slug === article.slug);
  const previous = articles[index - 1];
  const next = articles[index + 1];
  const number = seriesNumber(article.number);
  const headings = essayHeadings(article.markdown, published);
  return (
    <PublicSiteLayout>
      <main id="content" tabIndex={-1} className="public-editorial public-research">
        <EditorialHero
          eyebrow={`nohmi / docs / design research${number ? ` / ${number}` : ""}`}
          title={article.title}
          intro={article.summaryInBody ? null : article.summary}
        >
          <p className="site-label">{articleByline(article)}</p>
        </EditorialHero>
        <div className={`${publicContainer} public-editorial-body`}>
          <aside className="public-research-aside">
            <DocsSearchButton />
            <a className="site-link" href="/docs/#research">
              all research
            </a>
            {headings.length > 1 && (
              <nav aria-label="In this essay" className="public-research-contents">
                <p className="site-label">in this essay</p>
                <ol>
                  {headings.map(({ id, text }) => (
                    <li key={id}>
                      <a href={`#${id}`}>{text}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
          </aside>
          <div className="min-w-0">
            <ResearchMarkdown markdown={article.markdown} published={published} />
            {(previous || next) && (
              <nav aria-label="More research" className="public-research-pager">
                {previous && (
                  <a href={`/docs/research/${previous.slug}/`} rel="prev">
                    <span className="site-label">previous essay</span> <span>{previous.title}</span>
                  </a>
                )}
                {next && (
                  <a href={`/docs/research/${next.slug}/`} rel="next">
                    <span className="site-label">next essay</span> <span>{next.title}</span>
                  </a>
                )}
              </nav>
            )}
          </div>
        </div>
      </main>
      <DocsSearchDialog />
    </PublicSiteLayout>
  );
}
