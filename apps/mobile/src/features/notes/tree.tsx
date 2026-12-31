import type { NoteSummary } from "@personal-os/domain";
import { useUnstableGlobalHref } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { useHoldMenu } from "../../components/hold-menu";
import { tabular, touchTarget, useTheme, withAlpha } from "../../theme";
import { leavePage } from "../shell/leave-page";
import { usePersistedFlag } from "../shell/persisted-flag";
import { NoteIcon } from "./look";
import { useNoteActions } from "./note-rows";
import { openNote, wantsBeside } from "./open";
import { panes } from "./panes";
import { noteTitle, useNotes } from "./queries";

/** Pages deeper than this line up, so their names keep some room. */
const deepest = 5;
/** Past this the page itself lists the rest. */
const insideLimit = 200;
const sizes = {
  /** Beside a page, for a pointer. */
  sidebar: { row: 34, icon: 22, text: 14, chevron: 24, step: 16, gap: 8 },
  /** A page of its own, for a finger. */
  page: { row: 50, icon: 30, text: 17, chevron: touchTarget, step: 26, gap: 12 },
};

/**
 * A page in the tree of pages. Its arrow opens the pages inside in place, and this device
 * remembers which are open. A collection opens as a page instead, because it is made to be sorted
 * and filtered, not scrolled past.
 */
export function TreeRow({
  page,
  size = "page",
  depth = 0,
}: {
  page: NoteSummary;
  size?: keyof typeof sizes;
  depth?: number;
}) {
  const t = useTheme();
  const at = sizes[size];
  const { actions, sheet } = useNoteActions(page);
  const title = noteTitle(page);
  const { props: holding, menu, held } = useHoldMenu(title, actions);
  const [unfolded, toggle] = usePersistedFlag(`nohmi.note-tree-open.v1.${page.id}`);
  const collection = page.kind === "collection";
  const folds = page.childCount > 0 && !collection;
  const open = folds && unfolded;
  const inside = useNotes({ parentId: page.id, view: "all", limit: insideLimit }, open);
  const url = new URL(useUnstableGlobalHref() || "/", "https://nohmi.invalid");
  const selected = url.pathname === "/notes/page" && url.searchParams.get("id") === page.id;
  const arrow = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${open ? "Fold" : "Show"} pages in ${title}`}
      accessibilityState={{ expanded: open }}
      aria-expanded={open}
      onPress={toggle}
      style={({ pressed }) => ({
        width: at.chevron,
        height: at.row,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Chevron direction={open ? "down" : "right"} size="text" />
    </Pressable>
  );
  const small = size === "sidebar";
  return (
    <View role="group" aria-label={title}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: at.row,
          paddingLeft: Math.min(depth, deepest) * at.step,
          borderRadius: 10,
          backgroundColor: selected || held ? withAlpha(t.notes, 0.16) : "transparent",
        }}
      >
        {small && (folds ? arrow : <View style={{ width: at.chevron }} />)}
        <Pressable
          {...holding}
          accessibilityRole="link"
          accessibilityLabel={collection ? `${title}, ${page.childCount} pages` : title}
          aria-current={selected ? "page" : undefined}
          onPress={(event) => {
            const beside = wantsBeside(event);
            // The tree belongs to neither page, and a page always opens in the first half.
            leavePage(() => {
              panes.enter("main");
              openNote(page.id, beside);
            });
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: at.row,
            flexDirection: "row",
            alignItems: "center",
            gap: at.gap,
            paddingRight: small ? 10 : 0,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <NoteIcon page={page} size={at.icon} />
          <Text
            numberOfLines={small ? 1 : 2}
            maxFontSizeMultiplier={1.6}
            style={{ flex: 1, color: t.ink, fontSize: at.text, fontWeight: "500" }}
          >
            {title}
          </Text>
          {page.childCount > 0 && (collection || !small) && (
            <Text style={{ color: t.secondary, fontSize: small ? 13 : 15, ...tabular }}>
              {page.childCount.toLocaleString("en-US")}
            </Text>
          )}
        </Pressable>
        {!small && (folds ? arrow : <View style={{ width: at.chevron }} />)}
        {menu}
      </View>
      {open &&
        inside.data?.pages.map((child) => (
          <TreeRow key={child.id} page={child} size={size} depth={depth + 1} />
        ))}
      {sheet}
    </View>
  );
}
