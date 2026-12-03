import { resolveTodayDashboard, type TodayCard, type TodayDashboard } from "@personal-os/domain";

type Point = { x: number; y: number };
export type CardBox = Point & { width: number; height: number };
type Boxes = Partial<Record<TodayCard, CardBox>>;

/** Pack visible cards around fixed pins. Hidden cards do not consume a column turn. */
export function gridSlots(
  board: TodayDashboard,
  columns: number,
  hidden?: TodayCard,
  excluded?: ReadonlySet<TodayCard>,
) {
  const slots = board.slots.map((card) =>
    card === hidden || (card && excluded?.has(card)) ? null : card,
  );
  if (columns === 1) return slots;
  const counts = Array<number>(columns).fill(0);
  slots.forEach((card, index) => {
    if (card) counts[index % columns]!++;
  });
  // Preserve an already balanced layout. Only move unpinned cards to empty slots.
  for (const [index, card] of slots.entries()) {
    if (!card || board.preferences[card]?.pin !== undefined) continue;
    const column = index % columns;
    const target = slots.findIndex(
      (other, i) =>
        other === null &&
        counts[column]! - counts[i % columns]! > 1 &&
        !Object.values(board.preferences).some((pref) => pref.pin === i),
    );
    if (target < 0) continue;
    slots[target] = card;
    slots[index] = null;
    counts[column]!--;
    counts[target % columns]!++;
  }
  return slots;
}

function layout(
  slots: TodayDashboard["slots"],
  heights: Partial<Record<TodayCard, number>>,
  width: number,
  columns: number,
  gap: number,
  hidden?: TodayCard,
  autoHidden?: ReadonlySet<TodayCard>,
) {
  const bottoms = Array<number>(columns).fill(0);
  const boxes: Boxes = {};
  const cardWidth = (width - gap * (columns - 1)) / columns;
  slots.forEach((card, index) => {
    if (!card || card === hidden || autoHidden?.has(card)) return;
    const column = index % columns;
    const height = heights[card] ?? 0;
    boxes[card] = { x: column * (cardWidth + gap), y: bottoms[column]!, width: cardWidth, height };
    bottoms[column]! += height + gap;
  });
  return { boxes, height: Math.max(0, ...bottoms) - gap };
}

export function cardDragLayout(
  board: TodayDashboard,
  card: TodayCard,
  heights: Partial<Record<TodayCard, number>>,
  width: number,
  columns: number,
  gap: number,
  hidden?: TodayCard,
  autoHidden?: ReadonlySet<TodayCard>,
) {
  const original = layout(
    gridSlots(board, columns, hidden, autoHidden),
    heights,
    width,
    columns,
    gap,
    hidden,
    autoHidden,
  );
  const candidates = board.slots.flatMap((_, slot) => {
    if (
      Object.entries(board.preferences).some(([other, pref]) => other !== card && pref.pin === slot)
    )
      return [];
    const preferences = { ...board.preferences, [card]: { ...board.preferences[card], pin: slot } };
    const preview = resolveTodayDashboard(
      board.date,
      board.revision,
      preferences,
      board.composition,
      board.published,
    );
    const projected = layout(
      gridSlots(preview, columns, hidden, autoHidden),
      heights,
      width,
      columns,
      gap,
      hidden,
      autoHidden,
    );
    return [{ slot, ...projected }];
  });
  return { original, candidates };
}
