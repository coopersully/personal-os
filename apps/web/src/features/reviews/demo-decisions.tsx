import {
  type AgentAccessDomain,
  type AgentAccessWorkItem,
  localDayRange,
} from "@personal-os/domain";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Ref, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";
import { WorkspaceSearch, workspaceSearchFromParams } from "@/components/workspace-search";
import type { ChatDecision } from "./decision-reply";
import { FinanceDecisionCard } from "./finance-decision-card";
import { AttentionActions, MailRuleActions, ReviewActions } from "./review-actions";
import { SwipeDecisionCard } from "./swipe-decision-card";

type Decision = {
  id: string;
  domain: AgentAccessDomain;
  title: string;
  summary: string;
  choices?: [string, string];
  record?: AgentAccessWorkItem;
};
const examples: Decision[] = [
  {
    id: "sample-focus",
    domain: "calendar",
    title: "Move your focus block to 3:30?",
    summary:
      "The workshop overlaps its first 30 minutes. Moving the block keeps the full hour open before pickup.",
    choices: ["Move", "Keep as is"],
  },
  {
    id: "sample-mail",
    domain: "mail",
    title: "Highlight replies from the workshop team?",
    summary:
      "Two people are coordinating the guest list. Their replies can appear together in your morning mail highlights.",
    choices: ["Highlight", "Keep as is"],
  },
  {
    id: "sample-task",
    domain: "tasks",
    title: "Put the program update first?",
    summary: "The draft takes about 45 minutes and is due before tomorrow’s workshop.",
    choices: ["Prioritize", "Keep as is"],
  },
  {
    id: "sample-money",
    domain: "finances",
    title: "Use this category?",
    summary: "The $32 receipt is for workshop handouts.",
    choices: ["Accept", "Decline"],
  },
];
type Mark = { answer: string } | { until: number };
type Marks = Record<string, Mark>;
function markKey(item: Decision) {
  return item.id.startsWith("mail-rule:") && item.record
    ? `${item.id}@${item.record.updatedAt}`
    : item.id;
}
function readMarks(key: string): Marks {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function DecisionCard({
  userId,
  item,
  stacked,
  nextItem,
  replyRef,
  busy,
  onAnswer,
  onChanged,
}: {
  item: Decision;
  userId: string;
  stacked: boolean;
  replyRef?: Ref<ChatDecision> | undefined;
  nextItem?: Decision | undefined;
  busy: boolean;
  onAnswer: (answer: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [panel, setPanel] = useState<"context" | "options" | null>(null);
  const cardContainer = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  function openPanel(value: "context" | "options") {
    trigger.current =
      cardContainer.current?.querySelector<HTMLButtonElement>(
        value === "options"
          ? ".decision-card button:last-child"
          : ".decision-card button:first-child",
      ) ?? null;
    setPanel(value);
  }
  const nextIsAttention = nextItem?.record?.id.startsWith("attention:");
  const nextIsRule = nextItem?.id.startsWith("mail-rule:");
  const props = {
    decisionId: markKey(item),
    replyRef,
    domain: item.domain,
    title: item.title,
    summary: item.summary,
    stacked,
    nextCard: nextItem && {
      ...nextItem,
      title: nextIsRule ? `Turn on ${nextItem.title.replace(/^Review /, "")}?` : nextItem.title,
      sample: !!nextItem.choices,
      primary:
        nextItem.choices?.[0] ?? (nextIsRule ? "Accept" : nextIsAttention ? "Resolve" : "Review"),
      secondary:
        nextItem.choices?.[1] ?? (nextIsRule ? "Decline" : nextIsAttention ? "Dismiss" : "Context"),
    },
  };
  if (item.id === "sample-money")
    return (
      <>
        <SwipeDecisionCard
          {...props}
          summary=""
          sample
          disabled={busy}
          primary={{ label: "Accept", run: () => onAnswer("Supplies") }}
          secondary={{ label: "Decline", run: () => onAnswer("Decline") }}
        >
          <ItemGroup>
            <Item size="xs">
              <ItemContent>
                <ItemTitle>Print shop · $32</ItemTitle>
                <p>Workshop handouts</p>
              </ItemContent>
            </Item>
            <Item size="xs">
              <ItemContent>
                <ItemTitle>Proposed category</ItemTitle>
                <p>Supplies</p>
              </ItemContent>
            </Item>
          </ItemGroup>
          <Button variant="ghost" size="sm" onClick={() => setPanel("options")}>
            Choose category
          </Button>
        </SwipeDecisionCard>
        <ResponsiveDialog
          open={panel === "options"}
          onOpenChange={(open) => setPanel(open ? "options" : null)}
        >
          <ResponsiveDialogContent>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>Choose category</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>Print shop · $32</ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <ResponsiveDialogBody>
              {["Supplies", "Education", "Other"].map((label) => (
                <Button variant="outline" key={label} onClick={() => onAnswer(label)}>
                  {label}
                </Button>
              ))}
            </ResponsiveDialogBody>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      </>
    );
  if (item.choices) {
    const [yes, no] = item.choices;
    return (
      <SwipeDecisionCard
        {...props}
        sample
        disabled={busy}
        primary={{ label: yes, run: () => onAnswer(yes) }}
        secondary={{ label: no, run: () => onAnswer(no) }}
      />
    );
  }
  const record = item.record;
  if (!record) return null;
  if (/^finance-(review|action|contextual):/.test(record.id))
    return (
      <FinanceDecisionCard
        {...props}
        disabled={busy}
        item={record}
        userId={userId}
        onChanged={onChanged}
      />
    );
  if (record.id.startsWith("mail-rule:"))
    return (
      <MailRuleActions
        id={record.id.slice("mail-rule:".length)}
        onChanged={onChanged}
        renderCard={(name, evidence, activate, activationDisabled) => (
          <SwipeDecisionCard
            {...props}
            title={`Turn on ${name}?`}
            summary=""
            binary
            disabled={busy}
            primary={{ label: "Accept", run: activate, disabled: activationDisabled }}
            secondary={{ label: "Decline", run: () => onAnswer("Decline") }}
          >
            {evidence}
          </SwipeDecisionCard>
        )}
      />
    );
  if (record.id.startsWith("attention:"))
    return (
      <AttentionActions
        item={record}
        onChanged={onChanged}
        renderChoices={(resolve, dismiss, disabled) => (
          <SwipeDecisionCard
            {...props}
            disabled={busy || disabled}
            primary={{ label: "Resolve", run: resolve }}
            secondary={{ label: "Dismiss", run: dismiss }}
          />
        )}
      />
    );
  return (
    <div ref={cardContainer}>
      <SwipeDecisionCard
        {...props}
        disabled={busy}
        primary={{ label: "Review", run: () => openPanel("options") }}
        secondary={{ label: "Context", run: () => openPanel("context") }}
      />
      <ResponsiveDialog
        open={panel !== null}
        dismissible={!busy}
        onOpenChange={(open) => {
          if (!open && !busy) setPanel(null);
        }}
      >
        <ResponsiveDialogContent
          onCloseAutoFocus={(event) => {
            if (trigger.current?.isConnected && trigger.current !== document.body) {
              event.preventDefault();
              trigger.current.focus();
            }
          }}
          className="flex min-h-0 flex-col overflow-hidden sm:max-w-2xl"
          showCloseButton={!busy}
        >
          <ResponsiveDialogHeader className="shrink-0 pr-10">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <WorkspaceIcon size="sm" workspace={item.domain} />
              {workspaceIdentities[item.domain].label} ·{" "}
              {panel === "context" ? "Context" : "Review"}
            </div>
            <ResponsiveDialogTitle>{record.title}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{record.summary}</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            {panel === "options" && <ReviewActions item={record} onChanged={onChanged} />}
            {panel === "context" && Boolean(record.preview?.length) && (
              <dl className="grid gap-2 rounded-lg bg-secondary p-3 text-sm">
                {record.preview?.map((field) => (
                  <div key={field.label}>
                    <dt className="text-xs text-muted-foreground">{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </div>
  );
}

export function DemoDecisions({
  userId,
  timeZone,
  workspace,
  stack = false,
  chat = false,
  replyRef,
}: {
  userId: string;
  timeZone: string;
  workspace?: AgentAccessDomain;
  stack?: boolean;
  chat?: boolean;
  replyRef?: Ref<ChatDecision>;
}) {
  const client = useQueryClient();
  const [params] = useSearchParams();
  const search = stack ? "" : workspaceSearchFromParams(params).trim().toLocaleLowerCase();
  const busy = useIsMutating() > 0;
  const storageKey = `personal-os:demo:decisions:${userId}`;
  const marksKey = ["demo-decision-answers", userId];
  const { data: marks } = useQuery({
    queryKey: marksKey,
    queryFn: () => readMarks(storageKey),
    initialData: () => readMarks(storageKey),
    staleTime: Infinity,
  });
  const [now, setNow] = useState(Date.now);
  const [selected, setSelected] = useState("");
  const query = useQuery({
    queryKey: ["agent-access-work-items", "demo-decisions", userId],
    refetchInterval: chat ? 15_000 : false,
    queryFn: async ({ signal }) => {
      const rows: Decision[] = [];
      const unavailable = new Set<AgentAccessDomain>();
      let cursor: string | null = null;
      do {
        signal.throwIfAborted();
        const page = await api.listAgentAccessWorkItems({
          limit: 10,
          ...(cursor ? { cursor } : {}),
        });
        for (const record of page.items) {
          if (record.domain) rows.push({ ...record, domain: record.domain, record });
        }
        for (const domain of page.unavailableDomains) unavailable.add(domain);
        cursor = page.nextCursor;
      } while (cursor);
      return { rows, unavailable: [...unavailable] };
    },
  });
  useEffect(() => {
    const refresh = () => {
      client.setQueryData(["demo-decision-answers", userId], readMarks(storageKey));
      setNow(Date.now());
    };
    const timer = window.setTimeout(
      refresh,
      Math.max(1, Date.parse(localDayRange(new Date(now), timeZone).to) - Date.now()),
    );
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [client, now, storageKey, timeZone, userId]);

  const items = [...examples, ...(query.data?.rows ?? [])].filter((item) => {
    const mark = marks[markKey(item)] ?? marks[item.id];
    if (
      search &&
      ![item.title, item.summary, workspaceIdentities[item.domain].label].some((value) =>
        value.toLocaleLowerCase().includes(search),
      )
    )
      return false;
    return (
      (!workspace || item.domain === workspace) && (!mark || ("until" in mark && mark.until <= now))
    );
  });
  const index = Math.max(
    0,
    items.findIndex((item) => item.id === selected),
  );
  const current = items[index];
  function save(item: Decision, mark: Mark) {
    try {
      const next = { ...readMarks(storageKey), [markKey(item)]: mark };
      localStorage.setItem(storageKey, JSON.stringify(next));
      client.setQueryData(marksKey, next);
      if (stack) setSelected(items[(index + 1) % items.length]?.id ?? "");
      toast.success("answer" in mark ? "Demo answer saved." : "Decision snoozed until tomorrow.");
    } catch {
      toast.error("Couldn’t save this decision.");
    }
  }
  async function refreshReviews() {
    await client.invalidateQueries({ queryKey: ["agent-access-work-items"] });
    if (stack && current?.record) {
      const fresh = client.getQueryData<typeof query.data>([
        "agent-access-work-items",
        "demo-decisions",
        userId,
      ]);
      if (
        fresh &&
        !fresh.unavailable.includes(current.domain) &&
        !fresh.rows.some((row) => row.id === current.id)
      ) {
        setSelected(items[(index + 1) % items.length]?.id ?? "");
      }
    }
  }
  if (chat && !current && !query.isError && !query.data?.unavailable.length) return null;
  return (
    <section
      className={
        stack ? "grid gap-3" : "wide-page mx-auto grid w-full max-w-3xl content-start gap-4 pb-8"
      }
      aria-label={chat ? "Manager decision request" : stack ? "Decision stack" : "Decision list"}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        {stack ? (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {chat && "Needs your decision · "}
            {current ? `${index + 1} of ${items.length}` : "0 pending"}
          </span>
        ) : (
          <h2 className="text-xl font-semibold">
            {workspace ? workspaceIdentities[workspace].label + " decisions" : "All decisions"}
          </h2>
        )}
        {stack && (
          <Button variant="ghost" size="sm" asChild>
            <Link to="/reviews">View all</Link>
          </Button>
        )}
      </header>
      {!stack && (
        <nav aria-label="Decision workspaces" className="flex flex-wrap gap-1">
          <Button variant={!workspace ? "secondary" : "ghost"} size="sm" asChild>
            <Link to="/reviews">All</Link>
          </Button>
          {(["calendar", "mail", "tasks", "finances"] as const).map((domain) => (
            <Button
              key={domain}
              variant={workspace === domain ? "secondary" : "ghost"}
              size="sm"
              asChild
            >
              <Link to={`/${domain}/decisions`}>{workspaceIdentities[domain].label}</Link>
            </Button>
          ))}
        </nav>
      )}
      {!stack && <WorkspaceSearch label="Search decisions" />}
      <QueryFeedback query={query} title="Couldn’t load workspace decisions." />
      {query.data?.unavailable.some((domain) => !workspace || workspace === domain) && (
        <p className="text-sm text-muted-foreground">Some workspace decisions are unavailable.</p>
      )}
      {(stack && current ? [current] : items).map((item) => (
        <div key={item.id} className="grid min-w-0 gap-2">
          <DecisionCard
            item={item}
            userId={userId}
            replyRef={chat ? replyRef : undefined}
            stacked={stack && items.length > 1}
            nextItem={items[(index + 1) % items.length]}
            busy={busy}
            onAnswer={(answer) => save(item, { answer })}
            onChanged={refreshReviews}
          />
          <fieldset className="flex flex-wrap justify-between gap-1" aria-label="Queue controls">
            <Button
              disabled={busy}
              variant="ghost"
              size="sm"
              onClick={() =>
                save(item, { until: Date.parse(localDayRange(new Date(), timeZone).to) })
              }
            >
              Remind me tomorrow
            </Button>
            {stack && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy || items.length < 2}
                onClick={() => setSelected(items[(index + 1) % items.length]!.id)}
              >
                Next
              </Button>
            )}
          </fieldset>
        </div>
      ))}
      {!current && (
        <p className="text-sm text-muted-foreground">
          {query.isPending
            ? "Checking workspace decisions…"
            : search
              ? "No matching decisions."
              : "No decisions available right now."}
        </p>
      )}
    </section>
  );
}
