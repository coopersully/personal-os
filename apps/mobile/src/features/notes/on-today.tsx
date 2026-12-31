import { useQuery } from "@tanstack/react-query";
import { useShownInterval } from "../../navigation/shown";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { TodayRow, TodaySection } from "../briefing/today-list";
import { useOpenToday, useToday } from "./days";
import { openNote } from "./open";

/**
 * Notes on Today: the page for the day, for someone who keeps one, and pages about what is on today.
 * With neither there is no section.
 */
export function NotesOnToday() {
  const t = useTheme();
  const { session, state } = useAuth();
  const today = useToday();
  const openToday = useOpenToday();
  const { data } = useQuery({
    queryKey: ["notes", "today", state.user?.id, today],
    queryFn: () => session.api().getNotesToday(today),
    refetchInterval: useShownInterval(5 * 60_000),
    // Today stands without it.
    meta: { scopedReadFeedback: true },
  });
  if (!data || (!data.day && !data.about.length)) return null;
  return (
    <TodaySection title="Notes">
      {data.day && (
        <TodayRow
          icon="note"
          color={t.notes}
          title="Today’s page"
          context={data.day.made ? "Pick up where you left off" : "Not started yet"}
          onPress={openToday}
        />
      )}
      {data.about.map((page) => (
        <TodayRow
          key={page.id}
          icon="note"
          color={t.notes}
          title={page.title || "Untitled"}
          context={page.about ? `About ${page.about}` : null}
          onPress={() => openNote(page.id)}
        />
      ))}
    </TodaySection>
  );
}
