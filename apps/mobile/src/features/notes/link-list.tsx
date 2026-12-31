import { type NoteRecordRef, noteRecordKindLabels } from "@personal-os/domain";
import { useLayoutEffect } from "react";
import { Platform, Pressable, View } from "react-native";
import { DropdownRowFace, DropdownSurface } from "../../components/dropdown";
import type { IconName } from "../../components/icons";
import { recordIcons } from "./add-menu";
import type { LinkQuery } from "./editing";
import { useRecordSearch } from "./queries";
import type { Editor } from "./use-editor";
import { useSettled } from "./use-settled";

/** Something a line can link to. Without a record it is a page still to be made. */
export type LinkChoice = {
  id: string;
  label: string;
  icon: IconName;
  detail?: string;
  record?: NoteRecordRef;
};
const rows = Platform.OS === "web" ? 7 : 4;

/** The best of every workspace first, so seven pages don’t hide the task being looked for. */
function mix(found: LinkChoice[], term: string) {
  const seen = new Map<string, number>();
  const place = new Map<LinkChoice, number>();
  for (const choice of found) {
    const kind = choice.record?.kind ?? "";
    const nth = seen.get(kind) ?? 0;
    seen.set(kind, nth + 1);
    place.set(choice, nth + (choice.label.toLowerCase().startsWith(term) ? 0 : 100));
  }
  found.sort((a, b) => (place.get(a) ?? 0) - (place.get(b) ?? 0));
}

function useLinkChoices(link: LinkQuery | null, except: string) {
  const term = (link?.query ?? "").trim();
  const settled = useSettled(term);
  const pages = link?.by !== "@";
  const { data, isPlaceholderData } = useRecordSearch(pages ? "page" : undefined, settled);
  const ready = !!data && !isPlaceholderData && settled === term;
  const words = term.toLowerCase().split(/\s+/);
  const found: LinkChoice[] = (data ?? []).flatMap((record) =>
    record.state === "ok" &&
    !(record.kind === "page" && record.id === except) &&
    // What the words before the last letter found can still hold pages these words don’t.
    (ready || words.every((word) => record.title.toLowerCase().includes(word)))
      ? [
          {
            id: `${record.kind}:${record.id}`,
            label: record.title.trim() || "Untitled",
            icon: recordIcons[record.kind],
            ...(!pages && { detail: noteRecordKindLabels[record.kind] }),
            record: { kind: record.kind, id: record.id },
          },
        ]
      : [],
  );
  if (!pages) mix(found, words.join(" "));
  const named = found.some(({ label }) => label.toLowerCase() === term.toLowerCase());
  const choices = found.slice(0, pages && term && !named ? rows - 1 : rows);
  if (pages && term && ready && !named)
    choices.push({ id: "new", label: `New page “${term}”`, icon: "add" });
  return { choices, ready };
}

/**
 * What `[[` and `@` offer: pages, or anything in nohmi. It sits where the `/` list does, and the
 * keyboard moves through it the same way.
 */
export function LinkList({ editor, pageId }: { editor: Editor; pageId: string }) {
  return editor.linking ? <OpenList editor={editor} link={editor.linking} pageId={pageId} /> : null;
}
function OpenList({ editor, link, pageId }: { editor: Editor; link: LinkQuery; pageId: string }) {
  const { choices, ready } = useLinkChoices(link, pageId);
  const { offer } = editor;
  useLayoutEffect(() => {
    offer({ choices, ready });
    return () => offer(null);
  });
  if (!choices.length) return null;
  const web = Platform.OS === "web";
  return (
    <View
      {...(web && {
        onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
      })}
      style={
        web
          ? ({ paddingVertical: 6, maxWidth: 420, scrollMarginBottom: 84 } as object)
          : { paddingHorizontal: 12, paddingBottom: 8 }
      }
    >
      <DropdownSurface style={{ padding: 6 }}>
        {choices.map((choice, index) => (
          <Pressable
            key={choice.id}
            accessibilityRole="button"
            accessibilityLabel={
              choice.detail ? `${choice.label}, ${choice.detail}` : `Link ${choice.label}`
            }
            onPress={() => editor.linkTo(choice)}
          >
            {(state) => (
              <DropdownRowFace
                item={{
                  id: choice.id,
                  label: choice.label,
                  icon: choice.icon,
                  onPress: () => {},
                }}
                pictured
                lit={
                  state.pressed ||
                  !!(state as { hovered?: boolean }).hovered ||
                  index === link.at % choices.length
                }
              />
            )}
          </Pressable>
        ))}
      </DropdownSurface>
    </View>
  );
}
