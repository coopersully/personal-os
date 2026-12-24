import type { CalendarEvent } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import type { UndoOutcome } from "../../components/action-toast";
import type { DecisionResult, DecisionSide } from "../decisions/decision-stack";
import type { CalendarAnswers } from "./answer-store";
import {
  eventWriteFailure,
  useCalendarAnswers,
  useCalendarScope,
  useCalendars,
  useEventDefaults,
} from "./data";
import type { CalendarQuestion, ClashQuestion } from "./questions";

/** Carries out one answer: an event is added or moved, or the answer is kept on this device. */
export function useQuestionAnswer() {
  const { api, timeZone = "UTC" } = useCalendarScope();
  const { save } = useCalendarAnswers();
  const calendars = useCalendars();
  const defaults = useEventDefaults();
  const cache = useQueryClient();
  const reread = () => void cache.invalidateQueries({ queryKey: ["calendar"] });

  /** Keeps an answer, with an Undo that forgets it. */
  const remember = async (
    title: string,
    change: (answers: CalendarAnswers) => CalendarAnswers,
    forget: (answers: CalendarAnswers) => CalendarAnswers,
  ): Promise<DecisionResult> => {
    await save(change);
    return {
      outcome: "applied",
      title,
      undo: async () => {
        await save(forget);
        return "undone";
      },
    };
  };
  /** A write whose failure says whether the calendar may have changed. */
  const write = async (
    send: () => Promise<CalendarEvent>,
    title: string,
    revert: (saved: CalendarEvent) => Promise<unknown>,
  ): Promise<DecisionResult> => {
    try {
      const saved = await send();
      reread();
      return {
        outcome: "applied",
        title,
        undo: async (): Promise<UndoOutcome> => {
          try {
            await revert(saved);
            return "undone";
          } catch (error) {
            return eventWriteFailure(error) === "conflict" ? "changed" : "failed";
          } finally {
            reread();
          }
        },
      };
    } catch (error) {
      reread();
      const reason = eventWriteFailure(error);
      return { outcome: reason === "conflict" || reason === "gone" ? "stale" : "unconfirmed" };
    }
  };
  const settle = ({ clash }: ClashQuestion): Promise<DecisionResult> => {
    const { startsAt, endsAt } = clash;
    if (clash.kind === "move") {
      const { event } = clash;
      return write(
        () => api.updateEvent(event.id, { startsAt, endsAt, expectedUpdatedAt: event.updatedAt }),
        `Moved ${event.title}`,
        (saved) =>
          api.updateEvent(event.id, {
            startsAt: event.startsAt,
            endsAt: event.endsAt,
            expectedUpdatedAt: saved.updatedAt,
          }),
      );
    }
    const writable = (calendars.data ?? []).filter((calendar) => calendar.isWritable);
    const calendar =
      writable.find(({ id }) => id === defaults.calendarId) ??
      writable.find(({ isPrimary }) => isPrimary) ??
      writable[0];
    if (!calendar) return Promise.resolve({ outcome: "denied" });
    return write(
      () =>
        api.createEvent({
          calendarId: calendar.id,
          title: clash.task.title,
          startsAt,
          endsAt,
          timezone: timeZone,
        }),
      `Held time for ${clash.task.title}`,
      (saved) => api.deleteEvent(saved.id, { expectedUpdatedAt: saved.updatedAt }),
    );
  };

  return (question: CalendarQuestion, side: DecisionSide): Promise<DecisionResult> => {
    const yes = side === "yes";
    if (question.kind === "clash")
      return yes
        ? settle(question)
        : remember(
            "Left as it is",
            (answers) => ({ ...answers, declined: [...answers.declined, question.key] }),
            (answers) => ({
              ...answers,
              declined: answers.declined.filter((key) => key !== question.key),
            }),
          );
    if (question.kind === "away") {
      const count = question.events.length;
      return remember(
        yes ? `Hid ${count} event${count === 1 ? "" : "s"}` : "Kept them",
        (answers) => ({
          ...answers,
          away: { zone: question.zone, hide: yes ? question.rule : null },
        }),
        (answers) => ({ ...answers, away: null }),
      );
    }
    const { key } = question.pair;
    return remember(
      yes ? "Shown as one" : "Kept both",
      (answers) => ({ ...answers, pairs: { ...answers.pairs, [key]: yes ? "same" : "different" } }),
      (answers) => ({
        ...answers,
        pairs: Object.fromEntries(Object.entries(answers.pairs).filter(([other]) => other !== key)),
      }),
    );
  };
}
