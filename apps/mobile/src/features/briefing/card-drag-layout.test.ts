import { resolveTodayDashboard } from "@personal-os/domain";
import { expect, it } from "vitest";
import { cardDragLayout } from "./card-drag-layout";

it("makes room for the dragged card at the same position that pinning will save", () => {
  const board = resolveTodayDashboard(
    "2026-11-27",
    3,
    { weather: { pin: 2 } },
    {
      reason: "morning",
      cards: ["tasks", "mail", "schedule"],
      summaries: {},
    },
    true,
  );
  const { original, candidates } = cardDragLayout(
    board,
    "tasks",
    { tasks: 160, mail: 88, weather: 120, schedule: 100 },
    612,
    2,
    12,
  );
  expect(original.boxes.tasks).toMatchObject({ x: 0, y: 0 });
  expect(candidates.some((candidate) => candidate.slot === 2)).toBe(false);
  const target = candidates.find((candidate) => candidate.slot === 3)!;
  expect(target.boxes.tasks).toEqual({ x: 312, y: 112, width: 300, height: 160 });
  expect(target.boxes.mail).toMatchObject({ x: 0, y: 0 });
  expect(target.boxes.weather).toMatchObject({ x: 0, y: 100 });
  expect(board.slots.slice(0, 4)).toEqual(["tasks", "mail", "weather", "schedule"]);
});
