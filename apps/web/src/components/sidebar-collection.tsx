import { type ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { currentApiOrigin } from "@/api-origin";
import { ActionButton as Button } from "@/components/action-button";
import { SidebarIconAction } from "@/components/sidebar-cards";
import { collectionIconOptions } from "./collection-icons";
import {
  ChevronDownIcon,
  ClockIcon,
  GridIcon,
  type Icon,
  ListChecksIcon,
  ListTodoIcon,
  PinIcon,
  ProjectIcon,
} from "./icons";
import { SidebarOwner } from "./sidebar-cards";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import {
  SidebarGroup,
  SidebarMenu,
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

type Preferences = {
  closed: boolean;
  pinnedOnly: boolean;
  icons: Record<string, string>;
  recent: string[];
  pins: string[];
};

function readPreferences(key: string): Preferences {
  const ids = (values: unknown) =>
    Array.isArray(values) ? values.filter((id): id is string => typeof id === "string") : [];
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      closed: data.closed === true,
      pinnedOnly: data.pinnedOnly === true,
      icons: data.icons && typeof data.icons === "object" ? data.icons : {},
      recent: ids(data.recent),
      pins: ids(data.pins),
    };
  } catch {
    return { closed: false, pinnedOnly: false, icons: {}, recent: [], pins: [] };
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
  const [params] = useSearchParams();
  const { closed, recent, pinnedOnly } = preferences;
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
  const visible = compact
    ? ordered.filter((item) => item.id === current)
    : closed
      ? []
      : pinnedOnly
        ? ordered.filter((item) => pins.includes(item.id))
        : ordered;
  const DirectoryIcon =
    kind === "projects" ? ProjectIcon : kind === "mail" ? ListChecksIcon : ListTodoIcon;
  const directory = kind === "mail" ? "/mail?managed=lists" : `/tasks?view=${kind}`;
  const browsing =
    kind === "mail"
      ? params.get("managed") === "lists" && !params.has("list")
      : params.get("view") === kind;
  return (
    <SidebarGroup className="sidebar-collection">
      {!compact && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={name}
            aria-expanded={!closed}
            aria-controls={menuId}
            className="sidebar-collection-toggle flex-1"
            data-selected={closed && !!current}
            onClick={() => setPreferences((old) => ({ ...old, closed: !old.closed }))}
          >
            {title}
            <ChevronDownIcon aria-hidden />
          </button>
          {!closed && (
            <Button
              size="icon-xs"
              variant={pinnedOnly ? "secondary" : "ghost"}
              aria-label={`Pinned ${name.toLowerCase()} only`}
              aria-pressed={pinnedOnly}
              onClick={() => setPreferences((old) => ({ ...old, pinnedOnly: !old.pinnedOnly }))}
            >
              <PinIcon aria-hidden weight={pinnedOnly ? "Filled" : "Outline"} />
            </Button>
          )}
        </div>
      )}
      <SidebarMenu id={menuId} hidden={!compact && closed} aria-label={name}>
        <SidebarMenuItem>
          <SidebarMenuButton asChild isActive={browsing} tooltip={`All ${title}`}>
            <Link
              to={directory}
              onClick={onNavigate}
              aria-label={`All ${title}`}
              aria-current={browsing ? "page" : undefined}
            >
              <DirectoryIcon aria-hidden />
              <span>All {title}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
        {pinnedOnly && !compact && !closed && !visible.length && (
          <li className="px-2 py-1 text-xs text-muted-foreground">
            No pinned {title.toLowerCase()}
          </li>
        )}
        {visible.map(({ id, label, icon: DefaultIcon, to, action, unread, paused }) => {
          const active = id === current;
          const chosen = collectionIconOptions.find(
            (option) => option.value === preferences.icons[id],
          );
          const Glyph = chosen?.icon ?? DefaultIcon;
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
              {kind !== "lists" && !compact && (
                <Popover>
                  <PopoverTrigger asChild>
                    <SidebarIconAction
                      showOnHover
                      className="collection-icon-trigger"
                      aria-label={`Choose icon for ${label}`}
                    >
                      <GridIcon aria-hidden />
                    </SidebarIconAction>
                  </PopoverTrigger>
                  <PopoverContent side="right" align="start" className="w-fit p-2">
                    <fieldset className="grid grid-cols-3 gap-1" aria-label={`Icon for ${label}`}>
                      {[
                        { icon: DefaultIcon, label: "Default", value: "" },
                        ...collectionIconOptions,
                      ].map(({ icon: Icon, label: option, value }) => (
                        <Button
                          key={value}
                          variant="ghost"
                          size="icon"
                          aria-label={option}
                          aria-pressed={(chosen?.value ?? "") === value}
                          onClick={() =>
                            setPreferences((old) => ({
                              ...old,
                              icons: { ...old.icons, [id]: value },
                            }))
                          }
                        >
                          <Icon aria-hidden weight={Glyph === Icon ? "Filled" : "Outline"} />
                        </Button>
                      ))}
                    </fieldset>
                  </PopoverContent>
                </Popover>
              )}
              {kind === "mail" ? (
                <SidebarIconAction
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
                </SidebarIconAction>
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
