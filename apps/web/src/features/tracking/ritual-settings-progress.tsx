import {
  localDateAt,
  localDateToIso,
  type RitualDefinition,
  type RitualOccurrence,
  ritualStreakCount,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api.js";
import { FireIcon } from "../../components/icons.js";
import { Badge } from "../../components/ui/badge.js";
import { useSettingsError } from "../../lib/settings-feedback.js";

export function RitualSettingsProgress({ definition }: { definition: RitualDefinition }) {
  const date = localDateToIso(localDateAt(new Date(), definition.timeZone));
  const history = useQuery({
    queryKey: ["ritual-history", "progress", definition.kind, date],
    queryFn: async () => {
      const items: RitualOccurrence[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listRitualHistory(cursor, { kind: definition.kind, dateTo: date });
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
  });
  useSettingsError(history.error, "Couldn’t load ritual progress.", () => history.refetch());
  if (!history.data)
    return (
      <span className="text-xs text-muted-foreground">
        {history.isError ? (
          <>
            <span aria-hidden="true">—</span>
            <span className="sr-only">Ritual progress unavailable</span>
          </>
        ) : (
          "Loading progress…"
        )}
      </span>
    );
  const entries = history.data
    .filter((item) => item.ritualId === definition.id)
    .map((item) => ({
      scheduledLocalDate: item.scheduledLocalDate,
      status: item.status,
      hasSteps: item.definition.steps.length > 0,
    }));
  const today = entries.find((item) => item.scheduledLocalDate === date);
  const streak = ritualStreakCount(
    definition,
    today ?? { scheduledLocalDate: date, status: "pending" },
    entries,
  );
  // The streak is a quiet number; there is no completion strip or warning (rituals spec, Dec 8).
  return (
    <Badge variant="secondary" className="text-muted-foreground">
      <FireIcon className="size-3" />
      {streak}-day streak
    </Badge>
  );
}
