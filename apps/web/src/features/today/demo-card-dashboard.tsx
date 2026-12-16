import { localDayRange } from "@personal-os/domain";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  CalendarIcon,
  CheckSquareIcon,
  ClockIcon,
  CompassIcon,
  GridIcon,
  ListChecksIcon,
  ListTodoIcon,
  MailIcon,
  PinIcon,
  SunIcon,
  TargetIcon,
  WalletIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const catalog = [
  { id: "decisions", title: "Decisions", icon: CheckSquareIcon },
  { id: "schedule", title: "Schedule", icon: CalendarIcon },
  { id: "tasks", title: "Tasks & reminders", icon: ListTodoIcon },
  { id: "weather", title: "Weather", icon: SunIcon },
  { id: "money", title: "Money", icon: WalletIcon },
  { id: "note", title: "Manager note", icon: CompassIcon },
  { id: "time", title: "Available time", icon: ClockIcon },
  { id: "mail", title: "Mail highlights", icon: MailIcon },
  { id: "goals", title: "Goal progress", icon: TargetIcon },
  { id: "review", title: "Day in review", icon: ListChecksIcon },
] as const;
type CardId = (typeof catalog)[number]["id"];
type Visibility = "show" | "hide" | "always";
type Preference = { slot?: number | undefined; visibility?: Visibility | undefined; date?: string };
type Preferences = Partial<Record<CardId, Preference>>;
const morningCards: CardId[] = ["decisions", "schedule", "tasks", "money"];
const sampleContent = {
  money: "Your next electricity payment is $84, due Friday.",
  note: "Start with your overdue reminders before picking up new work.",
  time: "A 30-minute opening would fit a review of your workshop notes.",
  mail: "The workshop team is waiting on a revised invitation.",
  goals: "Keep your running goal moving with a short river loop.",
  review: "Review your open commitments and choose what to carry forward.",
};

function readPreferences(key: string): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "{}");
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function DemoCardDashboard({
  userId,
  timeZone,
  decisions,
  schedule,
  tasks,
  weather,
}: {
  userId: string;
  timeZone: string;
  decisions: ReactNode;
  schedule: ReactNode;
  tasks: ReactNode;
  weather: ReactNode;
}) {
  const key = `personal-os:demo:today-cards:${userId}`;
  const [prefs, setPrefs] = useState(() => readPreferences(key));
  const localDay = () => new Date().toLocaleDateString("en-CA", { timeZone });
  const [day, setDay] = useState(localDay);
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      setDay(new Date().toLocaleDateString("en-CA", { timeZone }));
      clearTimeout(timer);
      timer = window.setTimeout(
        refresh,
        Math.max(1, Date.parse(localDayRange(new Date(), timeZone).to) - Date.now()),
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setPrefs(readPreferences(key));
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [key, timeZone]);

  function update(id: CardId, change: Preference) {
    const latest = readPreferences(key);
    const next = { ...latest, [id]: { ...latest[id], ...change } };
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setPrefs(next);
    } catch {
      toast.error("Couldn’t save your card preference.");
    }
  }

  function visibility(id: CardId) {
    const pref = prefs[id];
    if (pref?.visibility === "always" || pref?.date === day) return pref.visibility;
    return undefined;
  }
  const available = catalog.filter(
    ({ id }) =>
      !((id === "decisions" && decisions === null) || (id === "weather" && weather === null)),
  );
  function shown(id: CardId) {
    const choice = visibility(id);
    return choice ? choice === "show" : prefs[id]?.slot !== undefined || morningCards.includes(id);
  }

  const slots: (CardId | undefined)[] = Array(catalog.length).fill(undefined);
  for (const { id } of available) {
    const slot = prefs[id]?.slot;
    if (slot !== undefined) slots[slot] = id;
  }
  for (const { id } of available) {
    if (shown(id) && prefs[id]?.slot === undefined) slots[slots.indexOf(undefined)] = id;
  }
  const liveContent = { decisions, schedule, tasks, weather };
  return (
    <section className="demo-today" data-page="today" aria-label="Today cards">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Today at a Glance</h2>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="secondary" size="sm">
              <GridIcon />
              Cards
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" aria-label="Dashboard cards" className="demo-card-menu">
            <h3 className="px-1 font-semibold">Dashboard cards</h3>
            {available.map(({ id, title, icon: Icon }) => (
              <label
                htmlFor={"card-pref-" + id}
                key={id}
                className="flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-2 text-sm">
                  <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                  {title}
                </span>
                <NativeSelect
                  id={"card-pref-" + id}
                  size="sm"
                  aria-label={title + " visibility"}
                  value={visibility(id) ?? "auto"}
                  onChange={(event) =>
                    update(id, {
                      visibility:
                        event.target.value === "auto"
                          ? undefined
                          : (event.target.value as Visibility),
                      date: day,
                    })
                  }
                >
                  <option value="auto">
                    Automatic ·{" "}
                    {prefs[id]?.slot !== undefined || morningCards.includes(id)
                      ? "shown"
                      : "hidden"}
                  </option>
                  <option value="show">Show today</option>
                  <option value="hide">Hide for today</option>
                  <option value="always">Always hide</option>
                </NativeSelect>
              </label>
            ))}
          </PopoverContent>
        </Popover>
      </header>
      <div className="demo-today-grid">
        {Array.from(slots, (id, index) => {
          if (!id || !shown(id))
            return slots.slice(index + 1).some((item) => item && shown(item)) ? (
              <div key={"empty-" + catalog[index]!.id} aria-hidden="true" />
            ) : null;
          const card = catalog.find((item) => item.id === id)!;
          const pinned = prefs[id]?.slot !== undefined;
          return (
            <section className="demo-today-card" aria-label={card.title} key={id}>
              <header className="flex items-center justify-between gap-3">
                <h3 className="flex items-center gap-2 font-medium">
                  <card.icon className="size-4 text-muted-foreground" aria-hidden="true" />
                  {card.title}
                </h3>
                <Button
                  size="icon-sm"
                  variant={pinned ? "secondary" : "ghost"}
                  aria-label={(pinned ? "Unpin " : "Pin ") + card.title}
                  title={pinned ? "Unpin card" : "Pin in this position"}
                  aria-pressed={pinned}
                  onClick={() => update(id, { slot: pinned ? undefined : index })}
                >
                  <PinIcon />
                </Button>
              </header>
              {id === "decisions" || id === "schedule" || id === "tasks" || id === "weather" ? (
                liveContent[id]
              ) : (
                <div className="space-y-2">
                  <p className="text-sm">{sampleContent[id]}</p>
                  <small className="text-muted-foreground">Demo example</small>
                </div>
              )}
            </section>
          );
        })}
      </div>
      {catalog.every(({ id }) => !shown(id)) && (
        <p className="text-sm text-muted-foreground">
          Choose a card from the Cards menu to show it here.
        </p>
      )}
    </section>
  );
}
