import {
  type Database,
  todayDashboardDays,
  todayDashboardSettings,
  todayWeeklyReviews,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  addLocalDays,
  defaultTodayComposition,
  localDateAt,
  localDateToIso,
  type MorningTime,
  morningTimeSchema,
  parseLocalDate,
  resolveTodayDashboard,
  type TodayDashboard,
  type TodayPreference,
  type TodayPublication,
  todayCards,
  todayPreferenceSchema,
  todayPublicationSchema,
  type WeeklyPreference,
  weeklyPreferenceSchema,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { activeCoordinator } from "../coordinator-grant.js";
import { AppError } from "../errors.js";
import type { DashboardNotifier } from "../today-dashboard-notices.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, personOrDirectedAgent, requireScope } from "./support.js";

// Summaries are free-form and may combine sources even on a single workspace card.
const summaryScopes: AccessScope[] = [
  "today:delegate",
  "automations:read",
  "tasks:read",
  "reminders:read",
  "goals:read",
  "finances:read",
  "mail:read",
  "calendar:read",
];
function visibleBoard(board: TodayDashboard, principal: Principal): TodayDashboard {
  if (principal.actorType === "user" || summaryScopes.every((scope) => principal.scopes.has(scope)))
    return board;
  const { cards, reason } = board.composition;
  return { ...board, composition: { cards, reason, summaries: {} } };
}

export function registerTodayDashboard(
  app: Hono<AppEnv>,
  db: Database,
  now: () => Date,
  notifyDashboard?: DashboardNotifier,
) {
  async function board(
    principal: Principal,
    change?: TodayPublication | TodayPreference | MorningTime | WeeklyPreference,
  ) {
    const { userId } = principal;
    const result = await db.transaction(async (tx) => {
      // Lock a row that already exists, including on the account's first concurrent publish.
      const [owner] = await tx
        .select({ zone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId))
        .for(change ? "update" : "share");
      if (!owner) throw new AppError("not_found", "Account unavailable.");
      const date = localDateToIso(localDateAt(now(), owner.zone));
      const [settings] = await tx
        .select()
        .from(todayDashboardSettings)
        .where(eq(todayDashboardSettings.userId, userId));
      const [day] = await tx
        .select()
        .from(todayDashboardDays)
        .where(and(eq(todayDashboardDays.userId, userId), eq(todayDashboardDays.date, date)));
      const revision = settings?.revision ?? 0;
      const morningHour =
        change && "morningHour" in change ? change.morningHour : (settings?.morningHour ?? 8);
      const weeklyReviewEnabled =
        change && "weeklyReviewEnabled" in change
          ? change.weeklyReviewEnabled
          : (settings?.weeklyReviewEnabled ?? true);
      const preferences = settings?.preferences ?? {};
      let composition = day?.composition ?? defaultTodayComposition;
      const current = resolveTodayDashboard(
        date,
        revision,
        preferences,
        composition,
        !!day,
        morningHour,
        weeklyReviewEnabled,
      );
      if (!change) return current;
      if (date !== change.date || change.revision !== revision)
        throw new AppError("conflict", "Your dashboard changed. Refresh and try again.");
      if ("action" in change) {
        const { card, action } = change;
        const pref = { ...preferences[card] };
        if (change.slot !== undefined && action !== "pin")
          throw new AppError("invalid_request", "Only a pin can specify a position.");
        switch (action) {
          case "show":
          case "hide":
            if (pref.always) throw new AppError("conflict", "Clear Always hide first.");
            pref.daily = { date, visible: action === "show" };
            break;
          case "always":
            pref.always = true;
            delete pref.daily;
            break;
          case "auto":
            delete pref.daily;
            delete pref.always;
            break;
          case "unpin":
            delete pref.pin;
            break;
          case "pin": {
            const slot = current.slots.indexOf(card);
            if (slot < 0) throw new AppError("conflict", "Show the card before pinning it.");
            const target = change.slot ?? slot;
            if (todayCards.some((other) => other !== card && preferences[other]?.pin === target))
              throw new AppError(
                "conflict",
                "Another card is pinned there. Choose a different position.",
              );
            pref.pin = target;
            break;
          }
        }
        preferences[card] = pref;
      } else if ("cards" in change) {
        if (day && change.reason === "morning")
          throw new AppError("conflict", "The morning dashboard is already published.");
        if (change.reason !== "morning" && !day)
          throw new AppError("conflict", "Publish the daily layout first.");
        for (const part of [change.ranking, change.day])
          if (
            part &&
            (principal.actorType !== "agent" ||
              !(await activeCoordinator(tx, principal, now(), part.scheduleId)))
          )
            throw new AppError("forbidden", "Use the registered coordinator connection.");
        const written = change.day ?? composition.day;
        composition = {
          ...(composition.ranking ? { ranking: composition.ranking } : {}),
          ...(change.ranking ? { ranking: change.ranking } : {}),
          ...(written ? { day: written } : {}),
          reason: change.reason,
          cards: change.reason === "content_update" ? composition.cards : change.cards,
          summaries:
            change.reason === "content_update"
              ? { ...composition.summaries, ...change.summaries }
              : change.summaries,
        };
        if (change.reason === "morning") {
          const sunday = new Date(date + "T12:00:00Z").getUTCDay() === 0;
          const review =
            sunday && weeklyReviewEnabled
              ? await tx.query.todayWeeklyReviews.findFirst({
                  columns: { periodStart: true },
                  where: and(
                    eq(todayWeeklyReviews.userId, userId),
                    eq(
                      todayWeeklyReviews.periodStart,
                      localDateToIso(addLocalDays(parseLocalDate(date), -7)),
                    ),
                  ),
                })
              : undefined;
          await notifyDashboard?.(tx, userId, review ? "weekly" : "morning", date, revision + 1);
        } else if (change.reason === "plans_changed" && day) {
          const previous = day.composition;
          const sameOrder = previous.cards.join(",") === composition.cards.join(",");
          const sameContent = todayCards.every(
            (card) => previous.summaries[card] === composition.summaries[card],
          );
          if (!sameOrder || !sameContent)
            await notifyDashboard?.(tx, userId, "plans_changed", date, revision + 1);
        }
        await tx
          .insert(todayDashboardDays)
          .values({ userId, date, composition })
          .onConflictDoUpdate({
            target: [todayDashboardDays.userId, todayDashboardDays.date],
            set: { composition },
          });
      }
      await tx
        .insert(todayDashboardSettings)
        .values({ userId, revision: revision + 1, preferences, morningHour, weeklyReviewEnabled })
        .onConflictDoUpdate({
          target: todayDashboardSettings.userId,
          set: { revision: revision + 1, preferences, morningHour, weeklyReviewEnabled },
        });
      return resolveTodayDashboard(
        date,
        revision + 1,
        preferences,
        composition,
        !!day || "cards" in change,
        morningHour,
        weeklyReviewEnabled,
      );
    });
    return visibleBoard(result, principal);
  }
  app.get("/v1/today/dashboard", requireScope("today:read"), async (c) =>
    c.json(await board(c.get("principal"))),
  );
  app.patch(
    "/v1/today/morning-time",
    personOrDirectedAgent("today:read", "today:publish"),
    async (c) => c.json(await board(c.get("principal"), await parseBody(c, morningTimeSchema))),
  );
  app.patch(
    "/v1/today/preferences",
    personOrDirectedAgent("today:read", "today:publish"),
    async (c) =>
      c.json(
        await board(
          c.get("principal"),
          await parseBody(c, todayPreferenceSchema.or(weeklyPreferenceSchema)),
        ),
      ),
  );
  app.put(
    "/v1/today/dashboard",
    requireScope("today:read"),
    requireScope("today:publish"),
    async (c) =>
      c.json(await board(c.get("principal"), await parseBody(c, todayPublicationSchema))),
  );
}
