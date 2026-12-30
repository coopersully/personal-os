import { useState } from "react";
import {
  browserCalendarDestination,
  browserCalendarView,
} from "../src/features/calendar/browser-route";
import { BrowserCalendarGrid } from "../src/features/calendar/grid.web";

/** Calendar in the browser with its address kept in memory, for tests that move between views. */
export function BrowserCalendar({
  search: opening = "?view=next",
  leave = () => {},
}: {
  search?: string;
  /** Where any address outside Calendar goes. */
  leave?: (href: string) => void;
}) {
  const [search, setSearch] = useState(opening);
  const destination = browserCalendarDestination(search);
  const view = browserCalendarView(destination);
  return (
    <BrowserCalendarGrid
      view={view}
      destination={destination}
      includeWeekends={destination.weekends ?? true}
      navigate={(href) => {
        const url = new URL(href, "https://nohmi.test");
        if (url.pathname === "/calendar") setSearch(url.search);
        else leave(href);
      }}
    />
  );
}
