import { View } from "react-native";
import { useToday } from "../notes/days";
import { openGoTo } from "../notes/keys";
import { useNotes } from "../notes/queries";
import { TreeRow } from "../notes/tree";
import { SidebarAction, SidebarFoot, SidebarGroup, SidebarRow } from "./sidebar-parts";

const shown = 200;

/** Notes beside the page: where the person was, and every page as a tree. */
export function NotesSidebar() {
  const pages = useNotes({ view: "all", parentId: "none", limit: shown });
  const recent = useNotes({ view: "folded", limit: 100 });
  const pinned = recent.data?.pages.filter(({ pinnedAt }) => pinnedAt) ?? [];
  const top = pages.data?.pages.filter(({ pinnedAt }) => !pinnedAt) ?? [];
  return (
    <>
      <View style={{ gap: 1 }}>
        <SidebarAction label="Go to" icon="search" keys="⌘K" onPress={openGoTo} />
        <SidebarRow
          owner="notes"
          label="Today’s page"
          icon="calendar"
          href={`/notes/page?day=${useToday()}`}
          keys="⌘D"
        />
        <SidebarRow owner="notes" label="Recent" icon="clock" href="/notes" />
      </View>
      {pinned.length > 0 && (
        <SidebarGroup title="Pinned" id="notes-pinned">
          {pinned.map((page) => (
            <TreeRow key={page.id} page={page} size="sidebar" />
          ))}
        </SidebarGroup>
      )}
      {top.length > 0 && (
        <SidebarGroup title="Pages" id="notes-pages">
          {top.map((page) => (
            <TreeRow key={page.id} page={page} size="sidebar" />
          ))}
          {!!pages.data?.nextOffset && (
            <SidebarRow owner="notes" label="All pages" icon="views" href="/notes/pages" />
          )}
        </SidebarGroup>
      )}
    </>
  );
}

export function NotesSidebarFoot() {
  return (
    <SidebarFoot>
      <SidebarRow owner="notes" label="Collections" icon="grid" href="/notes/collections" />
      <SidebarRow owner="notes" label="Templates" icon="categoryLayers" href="/notes/templates" />
      <SidebarRow owner="notes" label="Progress" icon="history" href="/notes/progress" />
      <SidebarRow owner="notes" label="Import" icon="inbox" href="/notes/import" />
      <SidebarRow owner="notes" label="Trash" icon="trash" href="/notes/trash" />
    </SidebarFoot>
  );
}
