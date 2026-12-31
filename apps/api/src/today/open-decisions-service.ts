import {
  type Database,
  financeCategories,
  users,
  workspaceDecisionDeferrals,
} from "@personal-os/database";
import {
  dateIn,
  financeAccountDropped,
  financeCategoryLabel,
  financeCategoryProposal,
  groupFinanceDecisions,
  type ManagedMailDecision,
  mailAskWords,
  managedMailAsk,
  type OpenDecision,
  type OpenDecisions,
  type OpenDecisionWorkspace,
  openDecisionsSchema,
  personCanAnswerFinanceQuestion,
  type ScheduleProposal,
  scheduleActBy,
  scheduleQuestion,
  standingMailOffer,
  type TasksAgentItem,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { createFinanceActionService } from "../finance/action-service.js";
import type { createFinancePaydayService } from "../finance/payday-service.js";
import type { createFinanceService } from "../finance/service.js";
import type { createManagedMailHostService } from "../mail/host-service.js";
import type { createMailService } from "../mail/service.js";
import type { createMailStewardshipService } from "../mail/stewardship-service.js";
import type { createTasksAgentService } from "../tasks/agent-service.js";
import type { createHabitService } from "../tasks/habit-service.js";
import type { createSharingService } from "../tasks/sharing-service.js";
import type { Principal, RequestLog } from "../types.js";
import { listTodayChoices } from "./choices.js";

type Workspace = OpenDecisionWorkspace["workspace"];

export type OpenDecisionsDependencies = {
  db: Database;
  now: () => Date;
  log?: ((entry: RequestLog) => void) | undefined;
  financeActions: Pick<
    ReturnType<typeof createFinanceActionService>,
    "listQuestionsPage" | "listReviewsPage"
  >;
  finances: Pick<
    ReturnType<typeof createFinanceService>,
    "getFinanceInbox" | "listFinanceAccounts"
  >;
  payday: Pick<ReturnType<typeof createFinancePaydayService>, "read">;
  mail: Pick<ReturnType<typeof createMailService>, "listRules" | "senderScreening"> & {
    managed: Pick<ReturnType<typeof createMailService>["managed"], "state">;
  };
  mailHosts: Pick<ReturnType<typeof createManagedMailHostService>, "setup">;
  mailQuestions: Pick<ReturnType<typeof createMailStewardshipService>, "listQuestions">;
  habits: Pick<ReturnType<typeof createHabitService>, "list">;
  sharing: Pick<ReturnType<typeof createSharingService>, "listPendingInvites">;
  tasksAgent: Pick<ReturnType<typeof createTasksAgentService>, "list">;
};

/** One card, with when it stops being useful. */
type Asked = OpenDecision & { closes?: string | null | undefined };
/** Cards from one owner. `more` counts those that are known to wait but were not read. */
type Queue = { asked: Asked[]; more?: number };

const SOON_MS = 24 * 60 * 60_000;
const money = (amount: number, currency: string | null | undefined) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency ?? "USD" }).format(amount);
/** Whole dollars when there are no cents to lose. */
const dollars = (cents: number) => money(cents / 100, "USD").replace(/\.00$/, "");
/** "Dana" from "Dana <dana@example.com>", or the address when that is all there is. */
const person = (sender: string) => sender.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? sender.trim();
/** Titles and reasons are the person's own words; a widget has room for a line or two of them. */
const short = (words: string, limit = 160) => {
  const line = words.replace(/\s+/g, " ").trim();
  return line.length > limit ? `${line.slice(0, limit - 1).trimEnd()}…` : line;
};

/**
 * Counts every question the app would ask now and hands over the one in front of each workspace.
 * It owns no rule about what is a decision: every read is the owning workspace's own, and the
 * filters are the ones its page applies (docs/design/decisions.md).
 */
export function createOpenDecisionsService(dependencies: OpenDecisionsDependencies) {
  const { db, finances, financeActions, mail, now } = dependencies;

  /** What the person put off until tomorrow, on their own day: `workspace:id:revision`. */
  async function putOff(userId: string, at: Date) {
    const [owner] = await db
      .select({ timeZone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Account unavailable.");
    const rows = await db
      .select({
        workspace: workspaceDecisionDeferrals.workspace,
        id: workspaceDecisionDeferrals.id,
        revision: workspaceDecisionDeferrals.revision,
      })
      .from(workspaceDecisionDeferrals)
      .where(
        and(
          eq(workspaceDecisionDeferrals.userId, userId),
          eq(workspaceDecisionDeferrals.planningDate, dateIn(owner.timeZone, at)),
        ),
      );
    return {
      timeZone: owner.timeZone,
      keys: new Set(rows.map((row) => `${row.workspace}:${row.id}:${row.revision}`)),
    };
  }
  type PutOff = Awaited<ReturnType<typeof putOff>>;

  // Mail: replies and rules, then questions, then new senders. Only senders ask without an agent.
  const path = "/mail/decisions";
  /** A reply asks who it goes to; anything else asks what would finish it, in its card's words. */
  function mailWords(decision: ManagedMailDecision, timeZone: string) {
    const from = short(person(decision.sourceSender), 60);
    const ask = managedMailAsk(decision);
    if (ask === "reply") return { question: `Reply to ${from}?`, detail: short(decision.title) };
    const words = mailAskWords(decision, now(), timeZone);
    const isOffer = !!standingMailOffer(decision, now());
    return {
      question: short(words.question),
      detail: short(isOffer ? words.detail : `From ${from}. ${words.detail}`),
    };
  }
  async function mailAgentAsks(principal: Principal, later: PutOff): Promise<Queue> {
    const { schedules } = await dependencies.mailHosts.setup(principal);
    if (!schedules.some((schedule) => schedule.state === "active")) return { asked: [] };
    const { userId } = principal;
    const [state, rules, questions] = await Promise.all([
      mail.managed.state(userId),
      mail.listRules(userId),
      dependencies.mailQuestions.listQuestions(userId, { limit: 1, status: "open" }),
    ]);
    return {
      asked: [
        ...state.decisions
          .filter((decision) => decision.state === "open")
          .map((decision) => ({
            id: `reply:${decision.threadId}`,
            ...mailWords(decision, later.timeZone),
            path,
            closes: decision.deadlineAt,
          })),
        ...rules
          .filter(
            (rule) =>
              !rule.enabled &&
              rule.declinedVersion !== rule.version &&
              !later.keys.has(`mail:${rule.id}:${rule.version}`),
          )
          .map((rule) => ({
            id: `rule:${rule.id}`,
            question: `Turn on “${short(rule.name, 80)}”?`,
            detail: "A rule for your mail",
            path,
          })),
        ...questions.items.map((question) => {
          const filing = question.kind === "needs_disposition" && question.options.length > 0;
          const place = question.options.find(({ value }) => value === question.suggestion?.answer);
          return {
            id: `question:${question.id}`,
            question: !filing
              ? short(question.reason)
              : place
                ? `File this under ${short(place.label, 60)}?`
                : "Where does this belong?",
            detail: question.conversation
              ? short(question.conversation.subject.trim() || "No subject")
              : null,
            path,
          };
        }),
      ],
      more: questions.total - questions.items.length,
    };
  }
  async function newSenders({ userId }: Principal): Promise<Queue> {
    const { next, pending } = await mail.senderScreening(userId);
    if (!next) return { asked: [], more: pending };
    return {
      asked: [
        {
          id: `sender:${next.address}`,
          question: `Let ${short(next.name?.trim() || next.address, 60)} in?`,
          detail: "Their first email to you",
          path,
        },
      ],
      more: Math.max(0, pending - 1),
    };
  }

  // Finances: the paycheck decides what the page says, so it comes first.
  async function pay({ userId }: Principal): Promise<Queue> {
    const {
      suggestedPaycheck: suggested,
      changedPaycheck: changed,
      paycheck,
      decisions,
    } = await dependencies.payday.read(userId);
    const path = "/finances/decisions";
    return {
      asked: [
        ...(suggested
          ? [
              {
                id: `paycheck:${suggested.incomeStreamId}`,
                question: "Is this your paycheck?",
                detail: `${short(suggested.name, 80)}, about ${dollars(suggested.amountCents)}`,
                path,
              },
            ]
          : []),
        ...(changed
          ? [
              {
                id: `changed-pay:${changed.transactionId}`,
                question: `Is ${dollars(changed.amountCents)} your new pay?`,
                detail: `${short(changed.name, 80)}, usually ${dollars(changed.expectedCents)}`,
                path,
              },
            ]
          : []),
        ...(paycheck ? decisions : []).map((choice) => ({
          id: `payday:${choice.id}`,
          question: `Put ${dollars(choice.amountCents)} toward ${short(choice.goalName, 80)}?`,
          detail: short(choice.reason),
          path,
        })),
      ],
    };
  }
  async function charges({ userId }: Principal, later: PutOff): Promise<Queue> {
    const inbox = await finances.getFinanceInbox(userId);
    const proposals = inbox.data.flatMap((item) => {
      const found = financeCategoryProposal(item);
      return found && !later.keys.has(`finances:${found.id}:${found.revision}`) ? [found] : [];
    });
    if (!proposals.length) return { asked: [] };
    const names = new Map(
      (
        await db
          .select({ id: financeCategories.id, name: financeCategories.name })
          .from(financeCategories)
          .where(eq(financeCategories.userId, userId))
      ).map((row) => [row.id, row.name]),
    );
    const groups = groupFinanceDecisions(
      proposals.filter(({ proposal }) => names.has(proposal.categoryId)),
    );
    return {
      asked: groups.flatMap(([first, ...rest]) => {
        if (!first) return [];
        const { transaction: tx } = first;
        const category = financeCategoryLabel(names.get(first.proposal.categoryId));
        const merchant = short(tx.merchant, 60);
        const total = [first, ...rest].reduce((sum, row) => sum + row.transaction.amount, 0);
        return [
          {
            id: `charge:${first.id}`,
            question: rest.length
              ? `File ${rest.length + 1} charges under ${category}?`
              : `File ${merchant} under ${category}?`,
            detail: [rest.length ? merchant : tx.accountName, money(total, tx.currencyCode)].join(
              " · ",
            ),
            path: "/finances/decisions",
          },
        ];
      }),
    };
  }
  async function financeAgentAsks({ userId }: Principal): Promise<Queue> {
    const path = "/finances";
    const reviews = await financeActions.listReviewsPage(userId, 1);
    const asked: Asked[] = [];
    let after: string | null | undefined;
    do {
      const page = await financeActions.listQuestionsPage(userId, 100, after ?? undefined);
      // An agent's question about its own refused change asks the person nothing.
      for (const question of page.questions.filter(personCanAnswerFinanceQuestion))
        asked.push({
          id: `finance-question:${question.id}`,
          question: short(question.prompt),
          detail: null,
          path,
        });
      after = page.nextAfter;
    } while (after);
    return {
      asked: [
        ...asked,
        ...reviews.reviews.map((review) => ({
          id: `finance-review:${review.id}`,
          question: "Keep these finance updates?",
          detail: "Changes your agent prepared",
          path,
        })),
      ],
      more: reviews.total - reviews.reviews.length,
    };
  }
  async function droppedAccounts({ userId }: Principal): Promise<Queue> {
    const { accounts } = await finances.listFinanceAccounts(userId, { includeExcluded: false });
    return {
      asked: accounts.filter(financeAccountDropped).map((account) => ({
        id: `dropped:${account.id}`,
        question: `Did you close ${short(account.name, 80)}?`,
        detail: `${short(account.institution, 80)} stopped sharing it`,
        path: "/finances",
      })),
    };
  }

  // Tasks and Calendar: a proposed time, then Tasks' own stack of invites, agent finds and habits.
  const times =
    (workspace: "tasks" | "calendar") =>
    async ({ userId }: Principal, later: PutOff, at: Date): Promise<Queue> => ({
      asked: (await listTodayChoices(db, userId, workspace, at, later.timeZone)).map(
        (proposal: ScheduleProposal) => ({
          id: `time:${proposal.id}`,
          question: scheduleQuestion({
            workspace,
            title: short(proposal.title, 80),
            at: proposal.scheduledAt,
            now: at,
            timeZone: proposal.timezone,
          }),
          detail: short(proposal.reason),
          path: `/${workspace}/decisions`,
          closes: scheduleActBy(proposal, at),
        }),
      ),
    });
  async function invites({ userId }: Principal): Promise<Queue> {
    return {
      asked: (await dependencies.sharing.listPendingInvites(userId)).map((invite) => ({
        id: `invite:${invite.id}`,
        question: `Join ${short(invite.projectName, 80)}?`,
        detail: `${short(invite.invitedBy.displayName, 60)} invited you`,
        path: "/tasks",
      })),
    };
  }
  async function agentTasks({ userId }: Principal): Promise<Queue> {
    const asks = (item: TasksAgentItem) => {
      const title = `“${short(item.title, 80)}”`;
      if (item.action === "add") return `Add ${title} to your tasks?`;
      if (item.action !== "reschedule" || !item.dueAt) return `Remove ${title} from your tasks?`;
      const day = new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone: item.timezone ?? "UTC",
      }).format(new Date(item.dueAt));
      return `Move ${title} to ${day}?`;
    };
    return {
      asked: (await dependencies.tasksAgent.list(userId))
        .filter((item) => item.status === "pending")
        .map((item) => {
          const why = item.action === "add" ? item.evidence?.summary : item.reason;
          return {
            id: `task:${item.id}`,
            question: asks(item),
            detail: why ? short(why) : null,
            path: "/tasks",
          };
        }),
    };
  }
  async function habitTimes(principal: Principal): Promise<Queue> {
    const { habits, suggestions } = await dependencies.habits.list(principal);
    const hidden = new Set(habits.filter((habit) => habit.sensitive).map((habit) => habit.id));
    return {
      asked: suggestions.map((suggestion) => {
        const when = new Intl.DateTimeFormat("en-US", {
          weekday: "long",
          hour: "numeric",
          minute: "2-digit",
          timeZone: suggestion.timeZone,
        }).format(new Date(suggestion.startsAt));
        return {
          id: `habit:${suggestion.habitId}:${suggestion.weekStart}`,
          // A habit marked private is never named on a widget.
          question: hidden.has(suggestion.habitId)
            ? "Make time for a private habit?"
            : `Make time for ${short(suggestion.name, 80)}?`,
          detail: `${when} is free`,
          path: "/tasks",
        };
      }),
    };
  }

  const owners: Record<
    Workspace,
    ((principal: Principal, later: PutOff, at: Date) => Promise<Queue>)[]
  > = {
    mail: [mailAgentAsks, newSenders],
    finances: [pay, financeAgentAsks, droppedAccounts, charges],
    calendar: [times("calendar")],
    tasks: [times("tasks"), invites, agentTasks, habitTimes],
  };
  /** With nothing about to close, the app asks in this order. */
  const order = ["mail", "finances", "calendar", "tasks"] as const;

  return {
    async read(principal: Principal, requestId: string): Promise<OpenDecisions> {
      const at = now();
      const later = await putOff(principal.userId, at);
      const closing = ({ closes }: Asked) => {
        const left = closes ? Date.parse(closes) - at.getTime() : Number.NaN;
        return left > 0 && left <= SOON_MS ? left : Number.POSITIVE_INFINITY;
      };
      const read = await Promise.all(
        order.map(async (workspace) => {
          if (!principal.scopes.has(`${workspace}:read`))
            return {
              soon: Number.POSITIVE_INFINITY,
              row: { workspace, coverage: "no_access" as const, count: 0, front: null },
            };
          const started = Date.now();
          // One owner that can't be read never hides what the others ask.
          const queues = await Promise.allSettled(
            owners[workspace].map((ask) => ask(principal, later, at)),
          );
          let failed = false;
          let count = 0;
          let front: Asked | null = null;
          for (const queue of queues) {
            if (queue.status === "rejected") {
              failed = true;
              const { reason } = queue;
              dependencies.log?.({
                durationMs: Date.now() - started,
                errorName: reason instanceof Error ? reason.name : "UnknownError",
                ...(reason instanceof AppError ? { errorCode: reason.code } : {}),
                event: "open_decisions_source_failed",
                method: "GET",
                path: "/v1/decisions/open",
                requestId,
                source: workspace,
                sourceOutcome: "failed",
                status: 200,
              });
              continue;
            }
            count += queue.value.asked.length + (queue.value.more ?? 0);
            // What closes within a day comes first; otherwise the first owner's first question.
            for (const asked of queue.value.asked)
              if (!front || closing(asked) < closing(front)) front = asked;
          }
          return {
            soon: front ? closing(front) : Number.POSITIVE_INFINITY,
            row: { workspace, coverage: failed ? ("failed" as const) : "covered", count, front },
          };
        }),
      );
      return openDecisionsSchema.parse({
        version: 1,
        // Sorting is stable, so equal ones keep the app's order.
        workspaces: read
          .sort((left, right) => (left.soon === right.soon ? 0 : left.soon < right.soon ? -1 : 1))
          .map(({ row }) => row),
        generatedAt: at.toISOString(),
      });
    },
  };
}
