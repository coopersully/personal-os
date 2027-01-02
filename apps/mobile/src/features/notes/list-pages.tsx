import type { NoteListQuery, NoteSummary } from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { PageProblems } from "../../components/feedback-places";
import { useWorkspaceHeader } from "../../components/header-page";
import { pictureOverlap } from "../../components/picture";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { Screen } from "../../components/screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useShellSidebar, useShellTitle } from "../../components/shell-title";
import { useTheme } from "../../theme";
import { progressAction } from "../progress/data";
import { PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { useKeptDrafts } from "./data";
import { useOpenToday } from "./days";
import { byDay, changedLabel, columns, sortByChange } from "./home-logic";
import { type LastPage, LastPageBanner, lastPagePicture, useLastPage } from "./home-picture";
import { importAction } from "./import-page";
import { NoteRow, TrashedRow } from "./note-rows";
import { newNote, openNotes } from "./open";
import { useNotes } from "./queries";
import { useNoteSearch } from "./search";
import { TreeRow } from "./tree";
import { NoteDecisions, TidiedPages, useNoteUpkeep } from "./upkeep";
import { useSettled } from "./use-settled";

/** Asks for the next hundred when there are more. */
function useList(query: NoteListQuery) {
  const [limit, setLimit] = useState(100);
  const list = useNotes({ ...query, limit });
  return {
    ...list,
    pages: list.data?.pages ?? [],
    more: list.data?.nextOffset && limit < 500 ? () => setLimit((now) => now + 100) : undefined,
  };
}

function ListPage({
  title,
  menu,
  children,
}: React.PropsWithChildren<{ title: string; menu: RowAction[] }>) {
  const titled = useShellTitle();
  // The sidebar already leads to everything in the menu.
  const sidebar = useShellSidebar();
  useKeptDrafts();
  useWorkspaceHeader({ menu });
  return (
    <Screen chrome tabBar refreshScope={["notes"]} contentMaxWidth={760}>
      <View style={{ gap: 14 }}>
        {!titled && <PageTitle title={title} />}
        {titled && !sidebar && menu.length > 0 && (
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <RowActions label="Notes actions" placement="header" actions={menu} />
          </View>
        )}
        {children}
      </View>
    </Screen>
  );
}
const trashAction: RowAction = {
  id: "trash",
  label: "Trash",
  icon: "trash",
  menuOnly: true,
  onPress: () => router.push("/notes/trash" as never),
};
const templatesAction: RowAction = {
  id: "templates",
  label: "Templates",
  icon: "categoryLayers",
  menuOnly: true,
  onPress: () => openNotes("templates"),
};
const collectionAction: RowAction = {
  id: "collection",
  label: "New collection",
  icon: "grid",
  onPress: () => newNote({ kind: "collection" }),
};

function Rows({
  list,
  empty,
  hint,
  children,
}: {
  list: ReturnType<typeof useList>;
  empty: string;
  hint?: string;
  children: (pages: NoteSummary[]) => React.ReactNode;
}) {
  const t = useTheme();
  if (list.isPending) return <Placeholder label="Loading notes" />;
  if (!list.data) return <Action label="Retry loading" onPress={() => void list.refetch()} />;
  if (!list.pages.length)
    return (
      <View style={{ paddingVertical: 40, gap: 6 }}>
        <Text style={{ color: t.ink, fontSize: 20, fontWeight: "600", textAlign: "center" }}>
          {empty}
        </Text>
        {!!hint && (
          <Text style={{ color: t.secondary, fontSize: 16, textAlign: "center" }}>{hint}</Text>
        )}
      </View>
    );
  return (
    <>
      {children(list.pages)}
      {list.more && <Action label="Show more" onPress={list.more} />}
    </>
  );
}
const group = (pages: readonly NoteSummary[]) => (
  <RowGroup plain>
    {pages.map((page) => (
      <NoteRow key={page.id} page={page} />
    ))}
  </RowGroup>
);

/** Recent opens on the page the person was last writing, then every page by the day it changed. */
export function RecentPage() {
  const q = useSettled(useNoteSearch().text);
  return q ? <SearchPage q={q} /> : <HomePage />;
}
function SearchPage({ q }: { q: string }) {
  const list = useList({ view: "recent", q });
  return (
    <ListPage title="Search" menu={useHomeMenu()}>
      <Rows list={list} empty="No notes match">
        {group}
      </Rows>
    </ListPage>
  );
}
/** A phone has no sidebar, so what the sidebar leads to is here. */
function useHomeMenu(): RowAction[] {
  const openToday = useOpenToday();
  return [
    {
      id: "today",
      label: "Today’s page",
      icon: "calendar",
      onPress: openToday,
    },
    collectionAction,
    templatesAction,
    ...(importAction ? [importAction] : []),
    progressAction("notes"),
    trashAction,
  ];
}

function HomePage() {
  const list = useList({ view: "folded" });
  // Until the list is read there is a page to open on. An empty Notes says how to begin instead.
  const last = useLastPage(list.data?.pages);
  if (list.error && !list.data) return <PlainHome list={list} />;
  if (last === null) return <PlainHome list={list} />;
  return <PicturedHome list={list} last={last} />;
}
function PlainHome({ list }: { list: ReturnType<typeof useList> }) {
  return (
    <ListPage title="Recent" menu={useHomeMenu()}>
      <Rows list={list} empty="No notes yet" hint="Press + and start writing.">
        {(pages) => <Days pages={pages} />}
      </Rows>
    </ListPage>
  );
}
function PicturedHome({
  list,
  last,
}: {
  list: ReturnType<typeof useList>;
  last: LastPage | undefined;
}) {
  const t = useTheme();
  const wide = useWindowDimensions().width >= 1200;
  useKeptDrafts();
  const menu = useHomeMenu();
  const upkeep = useNoteUpkeep().data;
  useWorkspaceHeader({ menu });
  const titled = useShellTitle();
  const sidebar = useShellSidebar();
  const days = list.data && (
    <>
      <NoteDecisions upkeep={upkeep} />
      <Days pages={list.pages} wide={!hasPictures && wide} />
      {list.more && <Action label="Show more" onPress={list.more} />}
      <TidiedPages upkeep={upkeep} />
    </>
  );
  if (hasPictures)
    return (
      <PictureScreen picture={lastPagePicture(last)} refreshScope={["notes"]}>
        {days}
      </PictureScreen>
    );
  return (
    <Screen chrome tabBar edgeToEdge refreshScope={["notes"]}>
      <LastPageBanner last={last} />
      <View
        style={{
          flexGrow: 1,
          marginTop: -pictureOverlap,
          borderTopLeftRadius: pictureOverlap,
          borderTopRightRadius: pictureOverlap,
          backgroundColor: t.canvas,
          paddingHorizontal: wide ? 48 : 20,
          paddingTop: 20,
          gap: 14,
        }}
      >
        <PageProblems />
        {titled && !sidebar && (
          // Beside the first day's name, so it takes no row of its own.
          <View style={{ position: "absolute", top: 18, right: 12, zIndex: 1 }}>
            <RowActions label="Notes actions" placement="header" actions={menu} />
          </View>
        )}
        {days}
      </View>
    </Screen>
  );
}

/** Pinned pages, then the rest under the day each changed. */
function Days({ pages, wide = false }: { pages: readonly NoteSummary[]; wide?: boolean }) {
  // The sidebar already holds the pinned pages.
  const sidebar = useShellSidebar();
  const pinned = pages.filter(({ pinnedAt }) => pinnedAt);
  const groups = [
    ...(pinned.length && !sidebar ? [{ title: "Pinned", pages: pinned }] : []),
    ...byDay(sidebar ? sortByChange(pages) : pages.filter(({ pinnedAt }) => !pinnedAt)),
  ];
  const drawn = ({ title, pages: some }: (typeof groups)[number]) => (
    <View key={title} style={{ gap: 10, marginBottom: 12 }}>
      <SectionTitle title={title} />
      <RowGroup plain>
        {some.map((page) => (
          <NoteRow key={page.id} page={page} value={changedLabel(page)} />
        ))}
      </RowGroup>
    </View>
  );
  if (!wide || groups.length < 2) return <>{groups.map(drawn)}</>;
  return (
    <View style={{ flexDirection: "row", gap: 56 }}>
      {columns(groups).map((side, index) => (
        <View key={index ? "right" : "left"} style={{ flex: 1, minWidth: 0 }}>
          {side.map(drawn)}
        </View>
      ))}
    </View>
  );
}

/** Pages: every page by name, with the pages inside it folded under it. */
export function PagesPage() {
  const q = useSettled(useNoteSearch().text);
  const list = useList({ view: "all", ...(q ? { q } : { parentId: "none" }) });
  return (
    <ListPage title={q ? "Search" : "Pages"} menu={[collectionAction, trashAction]}>
      <Rows
        list={list}
        empty={q ? "No notes match" : "No pages yet"}
        {...(!q && { hint: "Press + and start writing." })}
      >
        {(pages) =>
          q ? (
            group(pages)
          ) : (
            <View>
              {pages.map((page) => (
                <TreeRow key={page.id} page={page} />
              ))}
            </View>
          )
        }
      </Rows>
    </ListPage>
  );
}
const inside = ({ childCount }: NoteSummary) =>
  childCount
    ? `${childCount.toLocaleString("en-US")} ${childCount === 1 ? "page" : "pages"} inside`
    : "Empty collection";

/** Collections: sets of pages that keep the same facts, such as books or trips. */
export function CollectionsPage() {
  const q = useSettled(useNoteSearch().text);
  const list = useList({ view: "collections", ...(q && { q }) });
  return (
    <ListPage title="Collections" menu={[collectionAction, trashAction]}>
      <Rows
        list={list}
        empty={q ? "No collections match" : "No collections yet"}
        {...(!q && { hint: "Keep pages of one kind together, such as books, trips or recipes." })}
      >
        {(pages) => (
          <RowGroup plain>
            {pages.map((page) => (
              <NoteRow key={page.id} page={page} detail={inside(page)} />
            ))}
          </RowGroup>
        )}
      </Rows>
      {!list.pages.length && !q && list.data && (
        <SettingsAccentProvider workspace="notes">
          <View style={{ alignItems: "center" }}>
            <Action label="New collection" onPress={() => newNote({ kind: "collection" })} />
          </View>
        </SettingsAccentProvider>
      )}
    </ListPage>
  );
}

/** Pages that others start from. */
export function TemplatesPage() {
  const list = useList({ view: "templates" });
  return (
    <ListPage title="Templates" menu={[trashAction]}>
      <Rows
        list={list}
        empty="No templates yet"
        hint="Open a page you want to start others from, then choose Use as template."
      >
        {group}
      </Rows>
    </ListPage>
  );
}

export function TrashPage() {
  const list = useList({ view: "trash" });
  return (
    <ListPage title="Trash" menu={[]}>
      <Rows list={list} empty="Trash is empty">
        {(pages) => (
          <RowGroup plain>
            {pages.map((page) => (
              <TrashedRow key={page.id} page={page} />
            ))}
          </RowGroup>
        )}
      </Rows>
    </ListPage>
  );
}
