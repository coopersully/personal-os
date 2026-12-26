import { addDays } from "@personal-os/domain";
export type SpendingPeriod = "today" | "week" | "month" | "custom";
export function spendingPeriod(
  period: SpendingPeriod,
  anchor: string,
  weekStartsOn: "sunday" | "monday",
  through = anchor,
) {
  if (period === "custom") return { from: anchor, through };
  if (period === "today") return { from: anchor, through: anchor };
  if (period === "week") {
    const day = new Date(`${anchor}T12:00:00Z`).getUTCDay();
    const from = addDays(anchor, -((day - (weekStartsOn === "monday" ? 1 : 0) + 7) % 7));
    return { from, through: addDays(from, 6) };
  }
  const from = `${anchor.slice(0, 7)}-01`;
  const next = new Date(`${from}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, through: addDays(next.toISOString().slice(0, 10), -1) };
}
