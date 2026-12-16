import {
  addLocalDays,
  getDefaultWorkspacePreferences,
  type LocalDate,
  localDateAt,
  localDateTimeToUtc,
  localDateToIso,
  parseLocalDate,
  type User,
} from "@personal-os/domain";
import { type ReactNode, useContext, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ActionButton as ShadcnButton } from "@/components/action-button";
import {
  choiceFilter,
  FilterBubble,
  FilterBubbles,
  useDesktopFilters,
} from "@/components/data-view-controls";
import { ExpoWorkspaceContext } from "@/components/expo-workspace";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ColumnsIcon,
  GridIcon,
  type Icon,
  LocationFixedIcon,
} from "@/components/icons";
import { MutationFeedback } from "@/components/mutation-feedback";
import { Calendar as DatePicker } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { useMediaQuery } from "@/hooks/use-media-query";
import {
  useSaveWorkspacePreferences,
  useWorkspacePreferences,
} from "../workspace-settings/preferences.js";
import { WorkspacePreferenceRecovery } from "../workspace-settings/save-recovery";
import { type CalendarView, calendarPeriodDays, calendarViewFromSearch } from "./page.js";

const calendarViews: Array<{ icon: Icon; label: string; value: CalendarView }> = [
  { icon: CalendarIcon, label: "Day", value: "day" },
  { icon: ColumnsIcon, label: "Week", value: "week" },
  { icon: GridIcon, label: "Month", value: "month" },
];

export function CalendarAppBarIdentity({
  user,
  workspaceSwitcher,
}: {
  user: User;
  workspaceSwitcher: ReactNode;
}) {
  const [searchParams] = useSearchParams();
  const compactCalendar = useMediaQuery("(max-width: 560px)");
  const preferences = useWorkspacePreferences("calendar");
  const storedView = preferences.data?.preferences.calendarView;
  const defaultView: CalendarView =
    storedView && storedView !== "auto" ? storedView : compactCalendar ? "day" : "week";
  const expo = useContext(ExpoWorkspaceContext);
  const view =
    searchParams.get("view") === "agenda" && expo?.owns("/calendar", searchParams.toString())
      ? "day"
      : calendarViewFromSearch(searchParams.get("view"), defaultView);
  const includeWeekends = searchParams.has("weekends")
    ? searchParams.get("weekends") !== "0"
    : (preferences.data?.preferences.showWeekends ??
      getDefaultWorkspacePreferences("calendar").showWeekends);
  const requestedAnchor = searchParams.get("date");
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(requestedAnchor ?? "")
    ? parseLocalDate(requestedAnchor as string)
    : localDateAt(new Date(), user.planningTimezone);
  const weekStartsOn =
    preferences.data?.preferences.weekStartsOn ??
    getDefaultWorkspacePreferences("calendar").weekStartsOn;
  const days = useMemo(
    () => calendarPeriodDays(view, anchor, includeWeekends, weekStartsOn),
    [anchor, includeWeekends, view, weekStartsOn],
  );
  const start = days[0] as LocalDate;
  const end = days[days.length - 1] as LocalDate;
  const title =
    view === "day"
      ? formatLocalDate(start, { day: "numeric", month: "long", weekday: "long", year: "numeric" })
      : view === "week"
        ? calendarOrientationWeekTitle(start, end)
        : formatLocalDate(anchor, { month: "long", year: "numeric" });
  const compactTitle =
    view === "day"
      ? formatLocalDate(start, { day: "numeric", month: "short" })
      : view === "week"
        ? `${formatLocalDate(start, { month: "short" })} ${start.day}–${start.month === end.month ? "" : `${formatLocalDate(end, { month: "short" })} `}${end.day}`
        : formatLocalDate(anchor, { month: "short", year: "numeric" });
  const filters = useDesktopFilters();
  if (filters && !expo?.owns("/calendar", searchParams.toString()))
    return <span className="workspace-app-bar__title">Calendar</span>;
  // Expo's Calendar names its date or period in its own large title, as on iPhone, so the shell
  // header keeps only the workspace name instead of repeating it.
  if (expo?.owns("/calendar", searchParams.toString()))
    return workspaceSwitcher ? (
      <div className="calendar-app-bar__identity-cluster">
        <div className="calendar-workspace-switcher">{workspaceSwitcher}</div>
      </div>
    ) : null;

  return (
    <div className="calendar-app-bar__identity-cluster">
      {workspaceSwitcher ? (
        <div className="calendar-workspace-switcher">{workspaceSwitcher}</div>
      ) : null}
      <div className="calendar-app-bar__orientation">
        <h2 aria-label={title}>
          <span className="calendar-app-bar__title-full">{title}</span>
          <span aria-hidden="true" className="calendar-app-bar__title-compact">
            {compactTitle}
          </span>
        </h2>
      </div>
    </div>
  );
}

function calendarOrientationWeekTitle(start: LocalDate, end: LocalDate) {
  if (start.year === end.year && start.month === end.month) {
    return `${formatLocalDate(start, { month: "long" })} ${start.day}–${end.day}, ${start.year}`;
  }
  if (start.year === end.year) {
    return `${formatLocalDate(start, { day: "numeric", month: "short" })}–${formatLocalDate(end, { day: "numeric", month: "short" })}, ${start.year}`;
  }
  return `${formatLocalDate(start, { day: "numeric", month: "short", year: "numeric" })}–${formatLocalDate(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

export function CalendarAppBarControls({
  onToday,
  user,
  accounts,
  search,
}: {
  onToday: () => void;
  user: User;
  accounts: ReactNode;
  search?: ReactNode;
}) {
  const expo = useContext(ExpoWorkspaceContext);
  const filters = useDesktopFilters();
  const [choosingDate, setChoosingDate] = useState(false);
  const saveCalendarView = useSaveWorkspacePreferences("calendar");
  const [searchParams, setSearchParams] = useSearchParams();
  const compactCalendar = useMediaQuery("(max-width: 560px)");
  const compactPeriodNavigation = useMediaQuery("(max-width: 600px)");
  const preferences = useWorkspacePreferences("calendar");
  const storedView = preferences.data?.preferences.calendarView;
  const defaultView: CalendarView =
    storedView && storedView !== "auto" ? storedView : compactCalendar ? "day" : "week";
  const requestedView = searchParams.get("view");
  const view = calendarViewFromSearch(requestedView, defaultView);
  const requestedAnchor = searchParams.get("date");
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(requestedAnchor ?? "")
    ? parseLocalDate(requestedAnchor as string)
    : localDateAt(new Date(), user.planningTimezone);
  const updateCalendarState = (updates: Record<string, null | string>) =>
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(updates)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    });
  const movePeriod = (direction: -1 | 1) => {
    const date =
      view === "day"
        ? addLocalDays(anchor, direction)
        : view === "week"
          ? addLocalDays(anchor, direction * 7)
          : addCalendarMonths(anchor, direction);
    updateCalendarState({ date: localDateToIso(date), follow: "0" });
  };
  const selectView = (value: string) => {
    if (value === "agenda" && expo) {
      updateCalendarState({ view: "agenda", follow: null, weekends: null });
      return;
    }
    if (value === "day" || value === "week" || value === "month") {
      updateCalendarState({ view: value });
      saveCalendarView.mutate({ calendarView: value });
    }
  };
  const goToToday = () => {
    updateCalendarState({
      date: localDateToIso(localDateAt(new Date(), user.planningTimezone)),
      follow: "1",
    });
    onToday();
  };
  if (expo?.owns("/calendar", searchParams.toString()))
    return (
      <>
        {search}
        <WorkspaceHeaderControls label="Calendar accounts">{accounts}</WorkspaceHeaderControls>
      </>
    );
  return (
    <>
      <WorkspaceHeaderControls label="Calendar period">
        <div className="calendar-header-period-arrows">
          {" "}
          <ShadcnButton
            aria-label={`Previous ${view}`}
            onClick={() => movePeriod(-1)}
            size="icon"
            variant="ghost"
          >
            <ChevronLeftIcon aria-hidden="true" />
          </ShadcnButton>
          <ShadcnButton
            aria-label={`Next ${view}`}
            onClick={() => movePeriod(1)}
            size="icon"
            variant="ghost"
          >
            <ChevronRightIcon aria-hidden="true" />
          </ShadcnButton>
        </div>
      </WorkspaceHeaderControls>
      {search}
      <WorkspaceHeaderControls label="Calendar page controls">
        <fieldset className="calendar-app-bar__controls">
          <legend className="sr-only">Calendar controls</legend>
          {!saveCalendarView.recovery ? (
            <MutationFeedback feedback={saveCalendarView.feedback} />
          ) : null}
          <WorkspacePreferenceRecovery workspace="calendar" />
          <div className="calendar-app-bar__control-set">
            {filters ? (
              <WorkspaceHeaderControls label="Calendar filters" placement="filters">
                <FilterBubbles
                  filters={[
                    choiceFilter(
                      "view",
                      "View",
                      view,
                      calendarViews.map(({ value, label }) => [value, label] as const),
                      selectView,
                    ),
                    {
                      id: "date",
                      label: "Date",
                      active: true,
                      control: (
                        <Popover open={choosingDate} onOpenChange={setChoosingDate}>
                          <PopoverTrigger asChild>
                            <FilterBubble label="Date" active>
                              {formatLocalDate(anchor, {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })}
                            </FilterBubble>
                          </PopoverTrigger>
                          <PopoverContent
                            align="start"
                            className="w-fit p-0"
                            aria-label="Calendar date picker"
                          >
                            <DatePicker
                              autoFocus
                              mode="single"
                              captionLayout="dropdown"
                              weekStartsOn={
                                preferences.data?.preferences.weekStartsOn === "monday" ? 1 : 0
                              }
                              timeZone={user.planningTimezone}
                              startMonth={new Date(Date.UTC(anchor.year - 25, 0, 1, 12))}
                              endMonth={new Date(Date.UTC(anchor.year + 25, 11, 1, 12))}
                              selected={localDateTimeToUtc(anchor, 720, user.planningTimezone)}
                              defaultMonth={localDateTimeToUtc(anchor, 720, user.planningTimezone)}
                              onSelect={(date) => {
                                if (!date) return;
                                updateCalendarState({
                                  date: localDateToIso(localDateAt(date, user.planningTimezone)),
                                  follow: "0",
                                });
                                setChoosingDate(false);
                              }}
                            />
                          </PopoverContent>
                        </Popover>
                      ),
                    },
                  ]}
                />
              </WorkspaceHeaderControls>
            ) : (
              <WorkspaceHeaderControls label="Calendar title view" placement="title">
                <span>in</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <ShadcnButton aria-label={`Calendar view: ${view}`} size="sm" variant="ghost">
                      {view} view
                    </ShadcnButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuRadioGroup value={view} onValueChange={selectView}>
                      {calendarViews.map((option) => (
                        <DropdownMenuRadioItem
                          key={option.value}
                          value={option.value}
                          disabled={saveCalendarView.isPending || !!saveCalendarView.recovery}
                        >
                          <option.icon aria-hidden="true" />
                          {option.label}
                        </DropdownMenuRadioItem>
                      ))}
                      {expo && (
                        <DropdownMenuRadioItem value="agenda">
                          <CalendarIcon aria-hidden="true" />
                          Agenda
                        </DropdownMenuRadioItem>
                      )}
                    </DropdownMenuRadioGroup>
                    {compactPeriodNavigation ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuItem onSelect={goToToday}>
                            <LocationFixedIcon aria-hidden="true" />
                            Today
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => movePeriod(-1)}>
                            <ChevronLeftIcon aria-hidden="true" />
                            Previous {view}
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => movePeriod(1)}>
                            <ChevronRightIcon aria-hidden="true" />
                            Next {view}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </WorkspaceHeaderControls>
            )}
            {accounts}
            <div className="calendar-app-bar__period-navigation">
              <ShadcnButton
                aria-label="Today"
                aria-pressed={
                  (searchParams.has("follow")
                    ? searchParams.get("follow") !== "0"
                    : (preferences.data?.preferences.autoFollowToday ??
                      getDefaultWorkspacePreferences("calendar").autoFollowToday)) &&
                  (!requestedAnchor ||
                    requestedAnchor ===
                      localDateToIso(localDateAt(new Date(), user.planningTimezone)))
                }
                title="Follow today"
                className="calendar-app-bar__today"
                onClick={goToToday}
                size="icon"
                variant="ghost"
              >
                <LocationFixedIcon aria-hidden="true" data-icon="inline-start" />
              </ShadcnButton>
            </div>
          </div>
        </fieldset>
      </WorkspaceHeaderControls>
    </>
  );
}

function addCalendarMonths(date: LocalDate, amount: number): LocalDate {
  const monthIndex = date.month - 1 + amount;
  const year = date.year + Math.floor(monthIndex / 12);
  const month = (((monthIndex % 12) + 12) % 12) + 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { day: Math.min(date.day, daysInMonth), month, year };
}

function formatLocalDate(date: LocalDate, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" }).format(
    new Date(Date.UTC(date.year, date.month - 1, date.day, 12)),
  );
}
