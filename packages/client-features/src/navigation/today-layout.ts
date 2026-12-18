import {
  type TodayCard,
  type TodayDashboard,
  type TodayPreference,
  todayCards,
} from "@personal-os/domain";

// Decisions have their own surface. Keep reserved positions even when a card
// is hidden today. A published board wins over the fallback sky and schedule.
export function todayLayout(board?: TodayDashboard) {
  const order: TodayCard[] = ["schedule", "weather", "tasks"];
  const supported = todayCards.filter(
    (card) =>
      card !== "decisions" && (order.includes(card) || board?.composition.summaries[card]?.trim()),
  );
  const slots = Array<TodayCard | null>(todayCards.length).fill(null);
  const pinned = new Set<number>();
  const prefs = board?.preferences;
  for (const card of todayCards) {
    const position = prefs?.[card]?.pin;
    if (position === undefined) continue;
    pinned.add(position);
    if (supported.includes(card) && board?.slots.includes(card)) slots[position] = card;
  }
  const ranked = board?.published
    ? board.slots
    : [...order, ...supported.filter((card) => !order.includes(card))];
  for (const card of ranked) {
    if (!card || !supported.includes(card) || prefs?.[card]?.pin !== undefined) continue;
    const pref = prefs?.[card];
    if (
      board &&
      !board.slots.includes(card) &&
      !(card === "weather" && !board.published && !pref?.always && pref?.daily?.date !== board.date)
    )
      continue;
    const position = slots.findIndex((value, i) => !value && !pinned.has(i));
    if (position >= 0) slots[position] = card;
  }
  return { slots, supported, pinned };
}

export type CardChange = Pick<TodayPreference, "action" | "card" | "slot">;
export const todayLayoutKey = (owner: string) => ["today-layout", owner] as const;
export async function saveTodayLayout(
  board: TodayDashboard,
  change: CardChange,
  write: (input: TodayPreference) => Promise<TodayDashboard>,
) {
  const { card, slot, action } = change;
  let { date, revision } = board;
  if (action === "pin") {
    if (
      slot === undefined ||
      todayCards.some((id) => id !== card && board.preferences[id]?.pin === slot)
    )
      throw Error("Position unavailable");
    if (!board.slots.includes(card)) {
      // An automatic weather card may not yet be in the server's morning list.
      const shown = await write({ card, action: "show", date, revision });
      if (shown.date !== date || !shown.slots.includes(card)) throw Error("Dashboard changed");
      revision = shown.revision;
    }
  }
  return write({ ...change, date, revision });
}
