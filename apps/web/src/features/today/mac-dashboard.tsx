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
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { ActionButton } from "@/components/action-button";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  EditIcon,
  EyeOffIcon,
  GridIcon,
  MoreHorizontalIcon,
  PinIcon,
} from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { useErrorToast } from "@/lib/settings-feedback";

const CardActions = createContext<ReactNode>(null);

export function TodayCardHeader({ children }: { children: ReactNode }) {
  const actions = useContext(CardActions);
  if (!actions) return <>{children}</>;
  return (
    <header className="board-card-header">
      {children}
      {actions}
    </header>
  );
}

const visibility = [
  ["auto", "Automatic"],
  ["show", "Show today"],
  ["hide", "Hide today"],
  ["always", "Always hide"],
] as const;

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
  const canArrange = !!board && !query.isError;
  useErrorToast(
    query.error,
    board
      ? "Couldn’t refresh your cards. The last saved layout is shown."
      : "Couldn’t load your layout. The default cards are shown.",
    query.refetch,
  );
  useErrorToast(glance.error, "Couldn’t refresh today’s summary.", glance.refetch);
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
  const [editing, setEditing] = useState(false);
  const now = new Date();
  const sky = ritualSkyPresentation(now.getTime(), zone, weather);
  const verdict =
    glance.data && !glance.isError
      ? todayGlanceVerdictLine(glance.data.verdict, glance.data.timeZone, now)
      : "Today at a Glance";
  async function save(change: CardChange) {
    if (!canArrange || saving.current) return;
    saving.current = true;
    setBusy(true);
    endDrag();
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
      const recovered = await query.refetch();
      // A failed recovery already has a persistent retry toast from the query.
      if (!mounted.current || recovered.isError) toast.dismiss(id);
      else
        toast.error("Couldn’t confirm the layout change. Check the latest order and try again.", {
          id,
        });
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
    const index = visible.findIndex((item) => item.card === card);
    return (
      <div className="flex shrink-0 items-center gap-1">
        {editing &&
          ([-1, 1] as const).map((direction) => {
            const to = visible[index + direction];
            const Icon = direction < 0 ? ArrowLeftIcon : ArrowRightIcon;
            return (
              <ActionButton
                key={direction}
                variant="ghost"
                size="icon-sm"
                aria-label={`Move ${title} ${direction < 0 ? "earlier" : "later"} and pin`}
                disabled={!canArrange || !to || pinned.has(to.slot) || busy}
                onClick={() => to && void save({ card, action: "pin", slot: to.slot })}
              >
                <Icon aria-hidden />
              </ActionButton>
            );
          })}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <ActionButton
              size="icon-sm"
              variant="ghost"
              aria-label={`Arrange ${title}`}
              title={`Arrange ${title}`}
              className="board-options"
              disabled={!canArrange || busy}
            >
              {fixed ? <PinIcon aria-hidden weight="Filled" /> : <MoreHorizontalIcon aria-hidden />}
            </ActionButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52" aria-label={`${title} options`}>
            <DropdownMenuItem
              onSelect={() =>
                void save(fixed ? { card, action: "unpin" } : { card, action: "pin", slot })
              }
            >
              <PinIcon aria-hidden />
              {fixed ? "Unpin" : "Pin here"}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={visible.length < 2}>
                <GridIcon aria-hidden /> Move and pin
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent aria-label={`Dock ${title}`}>
                {visible.map(({ card: other, slot: target }, i) => (
                  <DropdownMenuItem
                    key={other}
                    disabled={target === slot || pinned.has(target)}
                    onSelect={() => void save({ card, action: "pin", slot: target })}
                  >
                    <span className="inline-grid size-5 place-items-center rounded bg-muted text-xs">
                      {i + 1}
                    </span>
                    {todayCardLabels[other]}
                    {target === slot ? (
                      <CheckIcon aria-hidden />
                    ) : pinned.has(target) ? (
                      <PinIcon aria-label="Pinned" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void save({ card, action: "hide" })}>
              <EyeOffIcon aria-hidden /> Hide for today
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };
  return (
    <div className="mac-board" data-page="today">
      <WorkspaceHeaderControls label="Today cards">
        <ActionButton
          size="icon"
          variant="ghost"
          disabled={!canArrange || busy}
          aria-pressed={editing}
          aria-label={editing ? "Finish editing cards" : "Edit cards"}
          onClick={() => {
            endDrag();
            setEditing((value) => !value);
          }}
        >
          {editing ? <CheckIcon aria-hidden /> : <EditIcon aria-hidden />}
        </ActionButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <ActionButton size="icon" variant="ghost" aria-label="Cards">
              <GridIcon aria-hidden />
            </ActionButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" aria-label="Dashboard cards" className="w-64">
            {canArrange ? (
              supported.map((card) => {
                const pref = board.preferences[card];
                const value = pref?.always
                  ? "always"
                  : pref?.daily?.date === board.date
                    ? pref.daily.visible
                      ? "show"
                      : "hide"
                    : "auto";
                return (
                  <DropdownMenuSub key={card}>
                    <DropdownMenuSubTrigger disabled={busy}>
                      {pref?.pin !== undefined && <PinIcon aria-hidden />}
                      {todayCardLabels[card]}
                      <span className="ml-auto text-xs text-muted-foreground">
                        {visibility.find(([key]) => key === value)?.[1]}
                      </span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuRadioGroup
                        value={value}
                        aria-label={`${todayCardLabels[card]} visibility`}
                        onValueChange={(action) =>
                          void save({ card, action: action as CardChange["action"] })
                        }
                      >
                        {visibility.map(([key, label]) => (
                          <DropdownMenuRadioItem
                            key={key}
                            value={key}
                            disabled={!!pref?.always && (key === "show" || key === "hide")}
                          >
                            {label}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                      {pref?.pin !== undefined && (
                        <DropdownMenuItem onSelect={() => void save({ card, action: "unpin" })}>
                          <PinIcon aria-hidden />
                          Unpin
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                );
              })
            ) : (
              <DropdownMenuItem disabled={query.isFetching} onSelect={() => void query.refetch()}>
                Reload cards
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </WorkspaceHeaderControls>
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
            data-editing={editing || undefined}
            draggable={editing && canArrange && !busy}
            onDragStart={(e) => {
              if (!editing || !canArrange || busy) {
                e.preventDefault();
                return;
              }
              e.dataTransfer.setData("text/plain", todayCardLabels[card]);
              e.dataTransfer.effectAllowed = "move";
              setMoving({ card, revision: board.revision, date: board.date });
            }}
            onDragEnd={endDrag}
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
              if (!moving || !canArrange || pinned.has(slot) || moving.card === card) return;
              if (moving.revision !== board.revision || moving.date !== board.date) {
                toast.error("The layout changed. Move the card again.");
                return;
              }
              void save({ card: moving.card, action: "pin", slot });
            }}
          >
            <CardActions.Provider value={controls(card, slot)}>
              {card !== "schedule" && card !== "tasks" && (
                <TodayCardHeader>
                  <h2>{todayCardLabels[card]}</h2>
                </TodayCardHeader>
              )}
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
                  <p>{board?.composition.summaries[card]}</p>
                </section>
              )}
            </CardActions.Provider>
          </fieldset>
        ))}
      </div>
    </div>
  );
}
