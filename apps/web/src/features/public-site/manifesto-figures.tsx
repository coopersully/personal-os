import { PersonalOsBrandMark } from "@/components/brand-marks";
import { Button } from "@/components/ui/button";
import { WorkspaceIcon } from "@/components/workspace-identity";
import { BRAND_LINE } from "../../brand.js";
import { SwipeDecisionCard } from "../reviews/swipe-decision-card.js";
import { MessageBubble } from "../texting/message-bubble.js";
import { GuideContent } from "./guide-visuals.js";

function ArticleFigure() {
  return (
    <figure className="manifesto-figure" id="article-sessions">
      <figcaption>Writing a blog post or article</figcaption>
      <dl className="grid gap-5">
        {(
          [
            ["Chat and Cowork", "13 rounds of conversation", 13],
            ["Claude Code", "1 human prompt", 1],
          ] as const
        ).map(([label, value, count]) => (
          <div key={label} data-figure-step>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="grid gap-2">
              {value}
              <span className="flex gap-1" aria-hidden="true">
                {Array.from({ length: count }, (_, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: each mark has a fixed ordinal in this static chart.
                  <i key={i} className="h-4 w-2 rounded-sm bg-foreground" />
                ))}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Median session ·{" "}
        <a
          className="underline"
          href="https://www.anthropic.com/research/economic-index-june-2026-report"
        >
          Anthropic Economic Index, June 2026
        </a>
      </p>
    </figure>
  );
}

function DinnerFigure() {
  return (
    <figure className="manifesto-figure" id="thursday-dinner">
      <figcaption className="sr-only">Example conversation using nohmi MCP tools</figcaption>
      <div className="grid justify-items-end gap-1" data-figure-step>
        <span className="site-label">You</span>
        <MessageBubble human>Can I afford dinner on Thursday?</MessageBubble>
      </div>
      <div className="grid justify-items-start gap-2" data-figure-step>
        <span className="site-label">Agent · 3 MCP tool calls</span>
        <ul className="manifesto-tool-list">
          {(
            [
              ["mail", "Read Jo’s invitation", "search_mail", "$38 per person, including tip."],
              ["calendar", "Checked Thursday’s dinner", "list_events", "Two guests are attending."],
              [
                "finances",
                "Checked the dining budget",
                "get_finance_category_budget_status",
                "$90 remains this month.",
              ],
            ] as const
          ).map(([workspace, action, tool, result]) => (
            <li key={workspace}>
              <Button
                variant="ghost"
                size="sm"
                className="manifesto-tool"
                popoverTarget={tool}
                title={tool}
              >
                <WorkspaceIcon size="sm" workspace={workspace} />
                {action}
              </Button>
              <div popover="auto" id={tool} className="manifesto-tool-detail">
                <code>{tool}</code>
                <p>{result}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid justify-items-start gap-1" data-figure-step>
        <MessageBubble human={false}>
          Yes. Dinner for two is $76. You’d have $14 left in your dining budget.
        </MessageBubble>
      </div>
    </figure>
  );
}

function ReplyFigure() {
  return (
    <figure className="manifesto-figure" id="dinner-reply">
      <figcaption>Ready to send. Your call.</figcaption>
      <p className="sr-only">
        Draft to Jo: “Thursday works. Count us both in.” You can edit or send the reply.
      </p>
      <div inert data-figure-step>
        <SwipeDecisionCard
          domain="mail"
          title="Confirm dinner with Jo?"
          summary="Reply to Jo · Thursday dinner"
          disabled={false}
          primary={{ label: "Send reply", run: () => {} }}
          secondary={{ label: "Edit", run: () => {} }}
        >
          <p>Thursday works. Count us both in.</p>
        </SwipeDecisionCard>
      </div>
      <p className="text-xs text-muted-foreground">Example · Mail draft awaiting approval</p>
    </figure>
  );
}

function ManifestoClosing() {
  return (
    <section
      id="next-steps"
      aria-labelledby="closing-line"
      className="manifesto-figure manifesto-closing scroll-mt-24 justify-items-center text-center"
    >
      <div className="flex items-center gap-2">
        <img src="/icon.svg" width="28" height="28" alt="" />
        <PersonalOsBrandMark />
      </div>
      <h2 id="closing-line" className="manifesto-closing-line">
        {BRAND_LINE}
      </h2>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button asChild>
          <a href="/#waitlist">join the waitlist</a>
        </Button>
        <Button asChild variant="ghost">
          <a href="/docs/">read the guide</a>
        </Button>
      </div>
    </section>
  );
}

export function ManifestoContent({ content }: { content: string }) {
  const figures = {
    article: ArticleFigure,
    dinner: DinnerFigure,
    reply: ReplyFigure,
    closing: ManifestoClosing,
  };
  return (
    <div className="manifesto-sections">
      {content.split(/<!-- manifesto:(article|dinner|reply|closing) -->/).map((part, index) => {
        if (index % 2 === 0) return <GuideContent key={part} content={part} />;
        const Figure = figures[part as keyof typeof figures];
        return <Figure key={part} />;
      })}
    </div>
  );
}
