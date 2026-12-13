import {
  type CardChange,
  saveTodayLayout,
  todayLayout,
  todayLayoutKey,
} from "@personal-os/client-features/navigation";
import {
  ritualSkyPresentation,
  type TodayCard,
  todayCardLabels,
  todayGlanceVerdictLine,
  type WeatherSnapshot,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { GridIcon, MoreHorizontalIcon, PinIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function MacDashboard({
  owner,
  zone,
  weather,
  children,
  ritual,
}: {
  owner: string;
  zone: string;
  weather: WeatherSnapshot | undefined;
  children: Record<"schedule" | "weather" | "tasks", ReactNode>;
  ritual: ReactNode;
}) {
  const client = useQueryClient();
  const queryKey = todayLayoutKey(owner);
  const query = useQuery({
    queryKey,
    queryFn: () => api.getTodayDashboard(),
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const glance = useQuery({
    queryKey: ["today", owner, "glance"],
    queryFn: () => api.getTodayGlance(),
    refetchInterval: 60000,
    retry: false,
  });
  const board = query.data;
  const { slots, pinned, supported } = todayLayout(board);
  const [moving, setMoving] = useState<{ card: TodayCard; revision: number; date: string }>();
  const [over, setOver] = useState<number>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [menu, setMenu] = useState<TodayCard>();
  const now = new Date();
  const sky = ritualSkyPresentation(now.getTime(), zone, weather);
  const verdict = glance.data
    ? todayGlanceVerdictLine(glance.data.verdict, glance.data.timeZone, now)
    : "Today at a Glance";
  async function save(change: CardChange) {
    if (!board || saving.current) return;
    saving.current = true;
    setBusy(true);
    setMenu(undefined);
    const id = toast.loading("Saving layout…");
    try {
      await client.cancelQueries({ queryKey });
      const updated = await saveTodayLayout(board, change, (input) => {
        if (!mounted.current) throw Error("Dashboard closed");
        return api.updateTodayPreference(input);
      });
      if (!mounted.current) return void toast.dismiss(id);
      await client.cancelQueries({ queryKey: queryKey });
      if (!mounted.current) return void toast.dismiss(id);
      client.setQueryData(queryKey, updated);
      toast.success("Layout saved", { id });
    } catch {
      if (!mounted.current) return void toast.dismiss(id);
      toast.error("Couldn’t confirm the layout change. Check the latest order and try again.", {
        id,
      });
      await query.refetch();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function endDrag() {
    setMoving(undefined);
    setOver(undefined);
  }
  const visible = slots.flatMap((card, slot) => (card ? [{ card, slot }] : []));
  const controls = (card: TodayCard, slot: number) => {
    const title = todayCardLabels[card];
    const fixed = board?.preferences[card]?.pin !== undefined;
    return (
      <Popover open={menu === card} onOpenChange={(open) => setMenu(open ? card : undefined)}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Arrange ${title}`}
            title="Drag to move or click for options"
            className="board-options"
            style={card === "weather" && weather ? { color: sky.ink } : undefined}
            disabled={!board || busy}
            draggable={!!board && !busy}
            onDragStart={(e) => {
              if (!board) return;
              e.dataTransfer.setData("text/plain", title);
              e.dataTransfer.effectAllowed = "move";
              setMoving({ card, revision: board.revision, date: board.date });
            }}
            onDragEnd={endDrag}
          >
            {fixed ? <PinIcon aria-hidden /> : <MoreHorizontalIcon aria-hidden />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="grid gap-2 w-56" aria-label={`${title} options`}>
          <Button
            variant="ghost"
            onClick={() =>
              void save(fixed ? { card, action: "unpin" } : { card, action: "pin", slot })
            }
          >
            {fixed ? "Unpin" : "Pin here"}
          </Button>
          <NativeSelect
            aria-label={`Dock ${title}`}
            value=""
            onChange={(e) => void save({ card, action: "pin", slot: Number(e.target.value) })}
          >
            <option value="" disabled>
              Move and pin…
            </option>
            {visible.map(({ card: other, slot: target }, index) => (
              <option key={other} value={target} disabled={slot === target || pinned.has(target)}>
                Position {index + 1} · {todayCardLabels[other]}
              </option>
            ))}
          </NativeSelect>
          <Button variant="ghost" onClick={() => void save({ card, action: "hide" })}>
            Hide for today
          </Button>
        </PopoverContent>
      </Popover>
    );
  };
  return (
    <div className="mac-board" data-page="today">
      <header
        className="board-hero"
        style={{
          color: sky.ink,
          background: `radial-gradient(ellipse 70% 55% at 85% 65%,color-mix(in srgb,${sky.hazeColor} ${sky.hazeOpacity * 100}%,transparent),transparent),linear-gradient(${sky.topColor},${sky.bottomColor})`,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <time style={{ color: sky.secondary }}>
            {new Intl.DateTimeFormat("en-US", {
              timeZone: zone,
              weekday: "long",
              month: "long",
              day: "numeric",
            }).format(now)}
          </time>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm">
                <GridIcon aria-hidden />
                Cards
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Dashboard cards" className="grid gap-3">
              {board ? (
                supported.map((card) => {
                  const pref = board.preferences[card];
                  return (
                    <div key={card} className="grid gap-1 text-sm">
                      <label htmlFor={`visibility-${card}`}>{todayCardLabels[card]}</label>
                      <NativeSelect
                        id={`visibility-${card}`}
                        aria-label={`${todayCardLabels[card]} visibility`}
                        disabled={busy}
                        value={
                          pref?.always
                            ? "always"
                            : pref?.daily?.date === board.date
                              ? pref.daily.visible
                                ? "show"
                                : "hide"
                              : "auto"
                        }
                        onChange={(e) =>
                          void save({ card, action: e.target.value as CardChange["action"] })
                        }
                      >
                        <option value="auto">Automatic</option>
                        <option value="show" disabled={pref?.always}>
                          Show today
                        </option>
                        <option value="hide" disabled={pref?.always}>
                          Hide today
                        </option>
                        <option value="always">Always hide</option>
                      </NativeSelect>
                      {pref?.pin !== undefined && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void save({ card, action: "unpin" })}
                        >
                          Unpin {todayCardLabels[card]}
                        </Button>
                      )}
                    </div>
                  );
                })
              ) : (
                <Button disabled={query.isFetching} onClick={() => void query.refetch()}>
                  Reload cards
                </Button>
              )}
            </PopoverContent>
          </Popover>
        </div>
        <h1>{verdict}</h1>
        {weather && (
          <p style={{ color: sky.secondary }}>
            {weather.location.shortLabel} · {Math.round(weather.temperatureF)}° ·{" "}
            {weather.condition}
          </p>
        )}
      </header>
      {ritual}
      <div className="board-grid" data-default={(!board?.published && !pinned.size) || undefined}>
        {visible.map(({ card, slot }) => (
          <fieldset
            key={card}
            className="board-tile"
            aria-label={todayCardLabels[card]}
            data-card={card}
            data-target={over === slot || undefined}
            onDragOver={(e) => {
              if (moving && !pinned.has(slot) && card !== moving.card) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(slot);
              }
            }}
            onDragLeave={(e) => {
              if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
                setOver(undefined);
            }}
            onDrop={(e) => {
              e.preventDefault();
              endDrag();
              if (!moving || !board || pinned.has(slot) || moving.card === card) return;
              if (moving.revision !== board.revision || moving.date !== board.date) {
                toast.error("The layout changed. Move the card again.");
                return;
              }
              void save({ card: moving.card, action: "pin", slot });
            }}
          >
            {controls(card, slot)}
            {card === "schedule" || card === "weather" || card === "tasks" ? (
              card === "weather" && weather ? (
                <section
                  className="board-weather"
                  aria-label="Weather"
                  style={{ backgroundColor: sky.topColor, color: sky.ink }}
                >
                  <p style={{ color: sky.secondary }}>
                    {weather.location.shortLabel} · {weather.condition}
                  </p>
                  <strong>{Math.round(weather.temperatureF)}°</strong>
                  {weather.usAqi !== null && (
                    <p style={{ color: sky.secondary }}>Air quality · {weather.usAqi}</p>
                  )}
                  {weather.alerts.map((alert) => (
                    <p key={alert.label}>{alert.label}</p>
                  ))}
                </section>
              ) : (
                children[card]
              )
            ) : (
              <section className="board-summary">
                <h2>{todayCardLabels[card]}</h2>
                <p>{board?.composition.summaries[card]}</p>
              </section>
            )}
          </fieldset>
        ))}
      </div>
    </div>
  );
}
