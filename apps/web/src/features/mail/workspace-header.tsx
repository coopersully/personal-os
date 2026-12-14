import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useContext, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { api } from "@/api";
import { FilterBubble, useDesktopFilters } from "@/components/data-view-controls";
import { FilterOptions } from "@/components/filter-options";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import { WorkspaceHeaderOptions } from "@/components/workspace-header-options";
import { desktopPageTitle, usesDesktopTitles } from "@/navigation/desktop-title";
import { ExpoWorkspaceContext } from "../../components/expo-workspace";
import { MailLayoutControl } from "./layout-control";
import { isMailListScope, mailListScopeFromSearch, mailListScopeParams } from "./mail";
import { managedMailViews } from "./managed-navigation";
export function MailAppBarControls({
  sync,
  search,
  accounts,
}: {
  sync: ReactNode;
  search: ReactNode;
  accounts: ReactNode;
}) {
  const host = useContext(ExpoWorkspaceContext);
  const { pathname, search: query } = useLocation();
  const [params, setParams] = useSearchParams();
  const shared = host?.owns(pathname, query);
  const returnToShared = !!host && params.get("layout") === "desktop";
  return (
    <div className="mail-app-bar__controls">
      {search}
      {accounts}
      {sync}
      <WorkspaceHeaderControls label="Mail page controls">
        <WorkspaceHeaderOptions>
          {!shared && <MailLayoutControl />}
          {returnToShared && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  next.delete("layout");
                  return next;
                })
              }
            >
              Shared layout
            </Button>
          )}
        </WorkspaceHeaderOptions>
      </WorkspaceHeaderControls>
    </div>
  );
}

/** The title changes mailbox scope while retaining account and search filters. */
export function MailAppBarTitle({ bubble = false }: { bubble?: boolean } = {}) {
  const bubbles = useDesktopFilters();
  const [params, setParams] = useSearchParams();
  const scope = mailListScopeFromSearch(params);
  const hosts = useQuery({
    queryKey: ["managed-mail-hosts"],
    queryFn: api.getManagedMailHostSetup,
  });
  const active = hosts.data?.schedules.some((s) => s.state === "active");
  const views = {
    all: "Inbox",
    unread: "Unread",
    starred: "Starred",
    snoozed: "Snoozed",
    sent: "Sent",
    drafts: "Drafts",
  };
  const managed = params.get("managed");
  const mailboxId = params.get("mailbox");
  const mailboxes = useQuery({
    queryKey: ["mailboxes"],
    queryFn: api.listMailboxes,
    enabled: !!mailboxId && usesDesktopTitles(),
  });
  const mailbox =
    mailboxId && usesDesktopTitles()
      ? mailboxes.data?.find((item) => item.id === mailboxId)
      : undefined;
  const label =
    Object.entries(managedMailViews).find(([view]) => view === managed)?.[1] ??
    (params.has("mailbox") ? "Mailbox" : views[scope]);
  const title = mailbox && !managed ? `Mail · ${mailbox.name}` : desktopPageTitle("mail", label);
  const [open, setOpen] = useState(false);
  const selectScope = (value: string) => {
    if (!isMailListScope(value)) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("managed");
      next.delete("list");
      next.delete("thread");
      next.delete("mailbox");
      for (const [key, entry] of Object.entries(mailListScopeParams(value))) {
        if (entry) next.set(key, entry);
        else next.delete(key);
      }
      return next;
    });
  };
  if (bubble)
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <FilterBubble
            label="Mailbox"
            active={scope !== "all" || !!mailboxId}
            aria-label={`Mailbox: ${label}`}
          >
            {mailbox?.name ?? label}
          </FilterBubble>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-2">
          <FilterOptions
            label="Mailbox"
            choices={Object.entries(views)}
            selected={mailboxId ? [] : [scope]}
            choose={(key) => {
              selectScope(key);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    );
  if (bubbles && !managed) return <span className="workspace-app-bar__title">{title}</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="workspace-app-bar__title"
          aria-label={title === label ? `Mail view: ${label}` : title}
        >
          {title}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={params.has("mailbox") || managed ? "" : scope}
          onValueChange={selectScope}
        >
          {Object.entries(views).map(([value, name]) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {Object.entries(managedMailViews)
          .filter(([view]) => view !== "decisions" || active)
          .map(([view, title]) => (
            <DropdownMenuItem asChild key={view}>
              <Link to={`/mail?managed=${view}`}>{title}</Link>
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
