import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { GuideChapter } from "./guide-pages.js";
import { PublicSiteLayout, publicContainer } from "./layout.js";
import { headingId, type ResearchArticle, researchHref } from "./research.js";

type DocumentSummary = { title: string; intro: string };

const helpLinks = [
  { href: "/about/", label: "about", description: "What nohmi is and who runs it." },
  { href: "/support/", label: "support", description: "How to reach a person." },
  { href: "/data-use/", label: "data use", description: "What an agent can read and do." },
  { href: "/privacy/", label: "privacy", description: "What we keep and why." },
  { href: "/terms/", label: "terms", description: "The agreement for using nohmi." },
  { href: "/sms/", label: "texting terms", description: "Texting consent and commands." },
];

/** Hub section anchors. Guide chapter anchors that land here move on to the guide. */
export const docsHubSections = ["library", "research", "policies"] as const;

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

/** `/docs/`: the guide, the manifesto, the design research and the policies, in that order. */
export function DocsHub({
  eyebrow,
  title,
  intro,
  guide,
  chapters,
  manifesto,
  articles,
}: DocumentSummary & {
  eyebrow: string;
  guide: DocumentSummary;
  chapters: readonly Pick<GuideChapter, "id" | "label">[];
  manifesto: DocumentSummary;
  articles: readonly ResearchArticle[];
}) {
  return (
    <PublicSiteLayout>
      <main
        id="content"
        tabIndex={-1}
        className="public-editorial public-docs"
        data-guide-chapters={chapters.map(({ id }) => id).join(" ")}
        data-hub-sections={docsHubSections.join(" ")}
      >
        <EditorialHero eyebrow={eyebrow} title={title} intro={intro} />
        <div className="public-docs-body">
          <section aria-labelledby="library" className="public-docs-section">
            <h2 id="library">start here</h2>
            <div className="public-docs-pair">
              <article className="site-tile public-docs-tile">
                <p className="site-label">{`guide · ${chapters.length} chapters`}</p>
                <h3>
                  <a href="/docs/guide/">{guide.title.replace(/\.$/, "")}</a>
                </h3>
                <p>{guide.intro}</p>
                <ol aria-label="Guide chapters" className="public-docs-chapters">
                  {chapters.map(({ id, label }) => (
                    <li key={id}>
                      <a href={`/docs/guide/#${id}`}>{label}</a>
                    </li>
                  ))}
                </ol>
              </article>
              <article className="site-tile site-tile--ink public-docs-tile">
                <p className="site-label">manifesto</p>
                <h3>
                  <a href="/manifesto/">why nohmi exists</a>
                </h3>
                <p>{manifesto.intro}</p>
                <a className="site-link" href="/manifesto/">
                  read the manifesto
                </a>
              </article>
            </div>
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
    </PublicSiteLayout>
  );
}

function headingText(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(headingText).join("");
  if (children && typeof children === "object" && "props" in children)
    return headingText((children.props as { children?: ReactNode }).children);
  return "";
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
  const used = new Set(["content"]);
  function anchor(text: string) {
    const base = headingId(text) || "section";
    let id = base;
    for (let suffix = 1; used.has(id); suffix++) id = `${base}-${suffix}`;
    used.add(id);
    return id;
  }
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
                    <span className="site-label">previous essay</span>{" "}
                    <span>{previous.title}</span>
                  </a>
                )}
                {next && (
                  <a href={`/docs/research/${next.slug}/`} rel="next">
                    <span className="site-label">next essay</span>{" "}
                    <span>{next.title}</span>
                  </a>
                )}
              </nav>
            )}
          </div>
        </div>
      </main>
    </PublicSiteLayout>
  );
}
