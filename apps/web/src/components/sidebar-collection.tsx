import { type ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { currentApiOrigin } from "@/api-origin";
import { ChevronDownIcon, ClockIcon, type Icon, PinIcon } from "./icons";
import { SidebarOwner } from "./sidebar-cards";
import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";

type Entry = {
  id: string;
  label: string;
  icon: Icon;
  to: string;
  action?: ReactNode;
  unread?: boolean;
  paused?: boolean;
};

type Preferences = { closed: boolean; recent: string[]; pins: string[] };

function readPreferences(key: string): Preferences {
  const ids = (values: unknown) =>
    Array.isArray(values) ? values.filter((id): id is string => typeof id === "string") : [];
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    return { closed: data.closed === true, recent: ids(data.recent), pins: ids(data.pins) };
  } catch {
    return { closed: false, recent: [], pins: [] };
  }
}

type Props = {
  kind: "projects" | "lists" | "mail";
  items: Entry[];
  selected: string | null;
  onNavigate: () => void;
  pinnedIds?: readonly string[] | undefined;
};

export function SidebarCollection(props: Props) {
  const owner = useContext(SidebarOwner);
  const storageKey = JSON.stringify(["nohmi.sidebar.v1", currentApiOrigin(), owner, props.kind]);
  return <Collection key={storageKey} storageKey={storageKey} {...props} />;
}

function Collection({
  kind,
  items,
  selected,
  onNavigate,
  pinnedIds,
  storageKey,
}: Props & { storageKey: string }) {
  const [preferences, setPreferences] = useState(() => readPreferences(storageKey));
  const saved = useRef(preferences);
  const { closed, recent } = preferences;
  const pins = kind === "mail" ? preferences.pins : (pinnedIds ?? []);
  const compact = useSidebar().state === "collapsed";
  const menuId = useId();
  const title = kind === "projects" ? "Projects" : "Lists";
  const name = kind === "mail" ? "Mail lists" : title;
  const byId = new Map(items.map((item) => [item.id, item]));
  const current = selected && byId.has(selected) ? selected : null;
  // Record the resolved destination, never a parent list or a filter in a global view.
  useEffect(() => {
    if (!current) return;
    setPreferences((old) =>
      old.recent[0] === current
        ? old
        : {
            ...old,
            recent: [current, ...old.recent.filter((id) => id !== current)].slice(0, 3),
          },
    );
  }, [current]);
  useEffect(() => {
    if (saved.current === preferences) return;
    saved.current = preferences;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      toast.error("Couldn’t save sidebar preferences on this device.", {
        id: "sidebar-preferences",
      });
    }
  }, [preferences, storageKey]);

  const ordered: Entry[] = [];
  for (const id of [...pins, ...recent]) {
    const entry = byId.get(id);
    if (entry) ordered.push(entry);
    byId.delete(id);
  }
  ordered.push(...byId.values());
  if (!items.length || (compact && !current)) return null;
  const visible = compact ? ordered.filter((item) => item.id === current) : closed ? [] : ordered;
  return (
    <SidebarGroup className="sidebar-collection">
      <button
        type="button"
        aria-label={name}
        aria-expanded={!closed}
        aria-controls={menuId}
        className="sidebar-collection-toggle"
        data-selected={closed && !!current}
        onClick={() => setPreferences((old) => ({ ...old, closed: !old.closed }))}
      >
        {title}
        <ChevronDownIcon aria-hidden />
      </button>
      <SidebarMenu id={menuId} hidden={!compact && closed} aria-label={name}>
        {visible.map(({ id, label, icon: Glyph, to, action, unread, paused }) => {
          const active = id === current;
          const pinned = pins.includes(id);
          const used = !pinned && recent.includes(id);
          const description = [
            pinned ? "Pinned" : used ? "Recently opened" : null,
            paused ? "Paused" : unread ? "Unread" : null,
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <SidebarMenuItem
              key={id}
              data-placement={pinned ? "pinned" : used ? "recent" : "other"}
            >
              <SidebarMenuButton asChild isActive={active} tooltip={label}>
                <Link
                  to={to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  aria-description={description || undefined}
                  title={label}
                >
                  <Glyph aria-hidden weight={active || unread ? "Filled" : "Outline"} />
                  <span data-user-content className={unread ? "font-semibold" : undefined}>
                    {label}
                  </span>
                </Link>
              </SidebarMenuButton>
              {pinned || used ? (
                <span aria-hidden className="sidebar-collection-marker">
                  {pinned ? <PinIcon weight="Filled" /> : <ClockIcon />}
                </span>
              ) : null}
              {kind === "mail" ? (
                <SidebarMenuAction
                  showOnHover
                  aria-label={`${pinned ? "Unpin" : "Pin"} ${label}`}
                  onClick={() =>
                    setPreferences((old) => ({
                      ...old,
                      pins: pinned ? old.pins.filter((key) => key !== id) : [id, ...old.pins],
                    }))
                  }
                >
                  <PinIcon aria-hidden weight={pinned ? "Filled" : "Outline"} />
                </SidebarMenuAction>
              ) : (
                action
              )}
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}
