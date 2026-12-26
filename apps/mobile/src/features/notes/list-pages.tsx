import type { NoteListQuery, NoteSummary } from "@personal-os/domain";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useWorkspaceHeader } from "../../components/header-page";
import { Placeholder } from "../../components/placeholder";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { Screen } from "../../components/screen";
import { useShellSidebar, useShellTitle } from "../../components/shell-title";
import { useTheme } from "../../theme";
import { PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { useKeptDrafts } from "./data";
import { NoteRow, TrashedRow } from "./note-rows";
import { newNote } from "./open";
import { useNotes } from "./queries";
import { useNoteSearch } from "./search";

/** The search text once typing has paused. */
function useSettled(text: string) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text.trim()), 200);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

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
  <RowGroup>
    {pages.map((page) => (
      <NoteRow key={page.id} page={page} />
    ))}
  </RowGroup>
);

/** Recent: what the person was just writing, pinned pages first. */
export function RecentPage() {
  const q = useSettled(useNoteSearch().text);
  const list = useList({ view: "recent", ...(q && { q }) });
  return (
    <ListPage title={q ? "Search" : "Recent"} menu={[collectionAction, trashAction]}>
      <Rows
        list={list}
        empty={q ? "No notes match" : "No notes yet"}
        {...(!q && { hint: "Press + and start writing." })}
      >
        {(pages) => {
          const pinned = q ? [] : pages.filter(({ pinnedAt }) => pinnedAt);
          const rest = pages.filter((page) => !pinned.includes(page));
          return (
            <>
              {pinned.length > 0 && (
                <>
                  <SectionTitle title="Pinned" />
                  {group(pinned)}
                </>
              )}
              {pinned.length > 0 && rest.length > 0 && <SectionTitle title="Recent" />}
              {rest.length > 0 && group(rest)}
            </>
          );
        }}
      </Rows>
    </ListPage>
  );
}

/** Pages: every page that is not inside another, by name. */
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
        {(pages) => (
          <RowGroup>
            {pages.map((page) => (
              <NoteRow key={page.id} page={page} {...(!q && { detail: inside(page) })} />
            ))}
          </RowGroup>
        )}
      </Rows>
    </ListPage>
  );
}
const inside = ({ childCount, kind, preview }: NoteSummary) =>
  childCount
    ? `${childCount.toLocaleString("en-US")} ${childCount === 1 ? "page" : "pages"} inside`
    : kind === "collection"
      ? "Empty collection"
      : preview || "Empty page";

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
          <RowGroup>
            {pages.map((page) => (
              <NoteRow key={page.id} page={page} detail={inside(page)} />
            ))}
          </RowGroup>
        )}
      </Rows>
      {!list.pages.length && !q && list.data && (
        <Action label="New collection" onPress={() => newNote({ kind: "collection" })} />
      )}
    </ListPage>
  );
}

export function TrashPage() {
  const list = useList({ view: "trash" });
  return (
    <ListPage title="Trash" menu={[]}>
      <Rows list={list} empty="Trash is empty">
        {(pages) => (
          <RowGroup>
            {pages.map((page) => (
              <TrashedRow key={page.id} page={page} />
            ))}
          </RowGroup>
        )}
      </Rows>
    </ListPage>
  );
}
