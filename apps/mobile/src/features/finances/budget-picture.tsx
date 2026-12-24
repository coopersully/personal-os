import type { FinanceBudgetStatus } from "@personal-os/domain";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { roomUnknown } from "./budget-overview";
import { categoryLabel } from "./category-presentation";
import { monthName, monthProgress, roomWords, wholeMoney } from "./money-pictures";
import { formatLocalDate } from "./presentation";
import { SpendingWater } from "./spending-picture";

const artHeight = 180;

/** One category's budget: the page fills as its money is used. */
export function categoryPicture({
  item,
  today,
  failed,
  dark,
}: {
  item: FinanceBudgetStatus | undefined;
  /** The person's own day, or null when their timezone isn't known. */
  today: string | null;
  failed: boolean;
  dark: boolean;
}): PictureProps {
  if (!item)
    return {
      palette: picturePalette.fog,
      title: failed ? "I couldn’t load this budget" : "Checking this budget",
      art: null,
      artHeight,
    };
  const name = categoryLabel(item.evidence?.categoryLabel ?? item.budget.category);
  const room = item.budget.limit + (item.carry?.confirmed ?? 0);
  const unknown = roomUnknown(item);
  const spentWords = `${wholeMoney(item.spent)} spent on ${name}`;
  if (unknown || !(room > 0))
    return {
      palette: picturePalette.fog,
      title: spentWords,
      detail: unknown ?? "Set a monthly limit to see what’s left.",
      art: null,
      artHeight: 70,
    };
  const progress = today ? monthProgress(item.budget.month, today) : null;
  const left = item.remaining;
  const used = item.spent / room;
  const spentLabel = `${wholeMoney(item.spent)} of ${wholeMoney(room)}`;
  const paceLabel = today ? `Even pace for ${formatLocalDate(today)}` : "";
  return {
    palette: dark ? picturePalette.mintDark : picturePalette.mint,
    title: roomWords(left, name),
    detail:
      progress && left > 0
        ? `About ${wholeMoney(left / progress.daysLeft)} a day until ${monthName(item.budget.month, 1)}`
        : `In ${monthName(item.budget.month)}`,
    art: (
      <SpendingWater
        height={artHeight}
        spent={item.spent}
        limit={room}
        usual={progress ? room * progress.part : null}
        spentLabel={spentLabel}
        usualLabel={paceLabel}
        tight={used > 1 || (used > 0.85 && used > (progress?.part ?? 1))}
        dark={dark}
      />
    ),
    artHeight,
    artLabel: progress
      ? `${spentLabel}. ${paceLabel}, ${wholeMoney(room * progress.part)}`
      : spentLabel,
  };
}
