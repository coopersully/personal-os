import { type Database, mailLearningChoices, mailSenderSignals } from "@personal-os/database";
import {
  type AnswerMailLearningInput,
  AUTOMATED_LOCAL_PART_PATTERN,
  MAIL_LEARNING_WINDOW_DAYS,
  MAIL_NEVER_OPENED_AFTER_DAYS,
  type MailLearnedHabit,
  type MailLearning,
  type MailSenderSignals,
  mailDomainSuggestions,
  mailHabitKey,
  mailHabitSummary,
  mailSenderHabit,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { AppError } from "../errors.js";

/** Signals older than this are rebuilt before they are read. */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * What "needs you" means in Mail, learned from plain counts of behavior. Habits for one sender are
 * applied silently and can be removed; a domain-wide rule applies only once the person accepts it.
 * Nothing here sends mail or changes anything at the provider.
 */
export function createMailLearningService(db: Database, now: () => Date) {
  async function refresh(userId: string) {
    const at = now();
    const since = new Date(at.getTime() - MAIL_LEARNING_WINDOW_DAYS * 86_400_000);
    const unopened = new Date(at.getTime() - MAIL_NEVER_OPENED_AFTER_DAYS * 86_400_000);
    await db.transaction(async (tx) => {
      // One rebuild per person at a time: a concurrent refresh waits here, then replaces the
      // rows this one wrote instead of colliding with them on insert.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`mail-learning:${userId}`}))`);
      await tx.delete(mailSenderSignals).where(eq(mailSenderSignals.userId, userId));
      await tx.execute(sql`
        with own as (
          select lower(email) as address from calendar_accounts
          where user_id = ${userId} and mail_enabled
        ),
        messages as (
          select m.thread_id, lower(trim(coalesce(m.from_address->>'address', ''))) as address,
            m.received_at
          from mail_messages m
          join mail_threads t on t.id = m.thread_id
          where t.user_id = ${userId} and t.deleted_at is null and m.received_at >= ${since}
        ),
        theirs as (
          select * from messages
          where address <> '' and address not in (select address from own)
            and not (split_part(address, '@', 1) ~* ${AUTOMATED_LOCAL_PART_PATTERN})
        ),
        replies as (
          select theirs.address, theirs.thread_id,
            min(extract(epoch from (reply.received_at - theirs.received_at)) / 60) as minutes
          from theirs
          join messages reply on reply.thread_id = theirs.thread_id
            and reply.address in (select address from own)
            and reply.received_at > theirs.received_at
          group by theirs.address, theirs.thread_id
        ),
        conversations as (
          select theirs.address, theirs.thread_id, max(theirs.received_at) as last_at,
            bool_or(t.unread) as unread, bool_or(t.starred) as starred,
            bool_or(exists (
              select 1 from mailboxes box
              where box.account_id = t.account_id and box.role = 'inbox' and box.deleted_at is null
                and t.remote_mailbox_ids @> jsonb_build_array(box.remote_mailbox_id)
            )) as in_inbox
          from theirs join mail_threads t on t.id = theirs.thread_id
          group by theirs.address, theirs.thread_id
        ),
        behavior as (
          select c.address,
            count(*)::int as conversations,
            count(r.thread_id)::int as replies,
            round(percentile_cont(0.5) within group (order by r.minutes))::int as reply_minutes,
            count(*) filter (where c.starred)::int as stars,
            count(*) filter (where not c.unread and not c.in_inbox and r.thread_id is null)::int
              as opened_then_archived,
            count(*) filter (where c.unread and c.last_at < ${unopened})::int as never_opened
          from conversations c
          left join replies r on r.address = c.address and r.thread_id = c.thread_id
          group by c.address
        ),
        answers as (
          -- Setup cards: agreeing with a flag, or rejecting a pass, both say "this needs me".
          select lower(answer->>'sender') as address,
            ((answer->>'wouldFlag')::boolean = (answer->>'agreed')::boolean) as yes
          from managed_mail_profiles p, jsonb_array_elements(p.profile->'calibration') answer
          where p.user_id = ${userId} and jsonb_typeof(p.profile->'calibration') = 'array'
          union all
          -- Decision cards: handling one says yes; dismissing one says no.
          select lower(d.card->>'sourceSender'), d.card->>'state' = 'resolved'
          from managed_mail_decisions d
          where d.user_id = ${userId} and d.card->>'state' in ('resolved', 'dismissed')
        ),
        answered as (
          select address, count(*) filter (where yes)::int as yes, count(*) filter (where not yes)::int as no
          from answers where coalesce(address, '') <> '' and address not in (select address from own)
          group by address
        )
        insert into mail_sender_signals (
          user_id, address, conversations, replies, reply_minutes, stars, answered_yes, answered_no,
          opened_then_archived, never_opened, refreshed_at
        )
        select ${userId}, coalesce(b.address, a.address), coalesce(b.conversations, 0),
          coalesce(b.replies, 0), b.reply_minutes, coalesce(b.stars, 0), coalesce(a.yes, 0),
          coalesce(a.no, 0), coalesce(b.opened_then_archived, 0), coalesce(b.never_opened, 0), ${at}
        from behavior b full join answered a on a.address = b.address
      `);
    });
    return at;
  }

  async function signals(userId: string) {
    return db.select().from(mailSenderSignals).where(eq(mailSenderSignals.userId, userId));
  }

  async function choices(userId: string) {
    const rows = await db
      .select({ key: mailLearningChoices.key, choice: mailLearningChoices.choice })
      .from(mailLearningChoices)
      .where(eq(mailLearningChoices.userId, userId));
    return new Map(rows.map((row) => [row.key, row.choice]));
  }

  /** The person's signals, rebuilt first when they are missing or older than a day. */
  async function freshSignals(userId: string) {
    const rows = await signals(userId);
    const refreshedAt = rows.reduce<Date | null>(
      (latest, row) => (!latest || row.refreshedAt > latest ? row.refreshedAt : latest),
      null,
    );
    if (refreshedAt && now().getTime() - refreshedAt.getTime() <= STALE_AFTER_MS) return rows;
    await refresh(userId);
    return signals(userId);
  }

  /** Learned habits and every domain suggestion they support, answered or not. */
  async function learn(userId: string) {
    const rows = await freshSignals(userId);
    const chosen = await choices(userId);
    const learned: MailLearnedHabit[] = [];
    for (const row of rows) {
      const counts: MailSenderSignals = {
        address: row.address,
        conversations: row.conversations,
        replies: row.replies,
        replyMinutes: row.replyMinutes,
        stars: row.stars,
        answeredYes: row.answeredYes,
        answeredNo: row.answeredNo,
        openedThenArchived: row.openedThenArchived,
        neverOpened: row.neverOpened,
      };
      const kind = mailSenderHabit(counts);
      if (!kind) continue;
      const key = mailHabitKey(kind, row.address);
      learned.push({
        key,
        kind,
        sender: row.address,
        summary: mailHabitSummary(kind, row.address),
        signals: counts,
      });
    }
    learned.sort((a, b) => a.sender.localeCompare(b.sender));
    return { chosen, learned, rows, suggestions: mailDomainSuggestions(learned) };
  }

  async function state(userId: string): Promise<MailLearning> {
    const { chosen, learned, rows, suggestions } = await learn(userId);
    return {
      refreshedAt: (rows[0]?.refreshedAt ?? now()).toISOString(),
      habits: learned.filter((habit) => chosen.get(habit.key) !== "removed"),
      suggestions: suggestions.filter((s) => !chosen.has(s.key)),
      rules: suggestions.filter((s) => chosen.get(s.key) === "accepted"),
    };
  }

  return {
    refresh,
    state,
    async answer(userId: string, input: AnswerMailLearningInput): Promise<MailLearning> {
      const current = await state(userId);
      const chosen = await choices(userId);
      const habit = current.habits.some((h) => h.key === input.key);
      const suggestion = current.suggestions.some((s) => s.key === input.key);
      const rule = current.rules.some((r) => r.key === input.key);
      // A removed rule is declined, so the Undo for that removal accepts it again.
      const declinedRule =
        chosen.get(input.key) === "declined" &&
        (await learn(userId)).suggestions.some((s) => s.key === input.key);
      const allowed =
        input.answer === "restore"
          ? chosen.has(input.key)
          : input.answer === "remove"
            ? habit || rule
            : suggestion || (input.answer === "accept" && declinedRule);
      if (!allowed)
        throw new AppError("not_found", "That learned preference isn’t available to change.");
      if (input.answer === "restore")
        await db
          .delete(mailLearningChoices)
          .where(
            and(eq(mailLearningChoices.userId, userId), eq(mailLearningChoices.key, input.key)),
          );
      else {
        // Removing an accepted domain rule declines it, so it is not suggested again.
        const choice =
          input.answer === "accept"
            ? "accepted"
            : input.answer === "decline" || rule
              ? "declined"
              : "removed";
        await db
          .insert(mailLearningChoices)
          .values({ userId, key: input.key, choice, decidedAt: now() })
          .onConflictDoUpdate({
            target: [mailLearningChoices.userId, mailLearningChoices.key],
            set: { choice, decidedAt: now() },
          });
      }
      return state(userId);
    },
    /**
     * Senders whose mail the learned habits and accepted rules say does or doesn't need the person,
     * for the inbox's status line. Removed habits are left out.
     */
    async applied(userId: string) {
      const rows = await freshSignals(userId);
      const chosen = await choices(userId);
      const needsYou: string[] = [];
      const notNeeded: string[] = [];
      for (const row of rows) {
        const kind = mailSenderHabit(row);
        if (!kind || chosen.get(mailHabitKey(kind, row.address)) === "removed") continue;
        (kind === "needs_you" ? needsYou : notNeeded).push(row.address);
      }
      const domains = [...chosen]
        .filter(([key, choice]) => choice === "accepted" && key.startsWith("not_needed_domain:"))
        .map(([key]) => key.slice("not_needed_domain:".length));
      return { domains, needsYou, notNeeded };
    },
  };
}

export type MailLearningService = ReturnType<typeof createMailLearningService>;
