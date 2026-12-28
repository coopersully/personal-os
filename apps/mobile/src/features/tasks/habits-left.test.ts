import type { TrackedHabit } from "@personal-os/domain";
import { expect, it } from "vitest";
import { habitsLeft } from "./habits-left";

const habit = (name: string, change: object = {}, entries: unknown[] = []) =>
  ({
    name,
    archived: false,
    paused: false,
    daysPerWeek: 3,
    week: {
      completed: 1,
      days: [
        { state: "today", entries },
        { state: "upcoming", entries: [] },
      ],
    },
    ...change,
  }) as unknown as TrackedHabit;

it("counts only habits that still want a day this week and have none logged today", () => {
  expect(
    habitsLeft([
      habit("Read"),
      habit("Logged", {}, [{}]),
      habit("Met", { daysPerWeek: 1 }),
      habit("Paused", { paused: true }),
      habit("Archived", { archived: true }),
      habit("No day yet", { week: { completed: 0, days: [] } }),
    ]).map(({ name }) => name),
  ).toEqual(["Read"]);
});
