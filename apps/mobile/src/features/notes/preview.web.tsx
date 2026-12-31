import {
  type Note,
  type NoteRecord,
  namedInline,
  noteText,
  parseNoteRecordHref,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useEffect, useState } from "react";
import { Text, View, type ViewInstance } from "react-native";
import { DropdownSurface } from "../../components/dropdown";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { NoteIcon } from "./look";
import { noteTitle, pageKey, useNoteRecords } from "./queries";
import { recordName } from "./record-title";

type Over = { id: string; left: number; top: number; above: boolean };
/** Long enough that a pointer passing by opens nothing. */
const wait = 400;
const width = 320;
const tallest = 210;

/** The first words of a page, without its marks. */
export const firstWords = (note: Pick<Note, "blocks">, records?: ReadonlyMap<string, NoteRecord>) =>
  noteText(note.blocks)
    .split("\n")
    .slice(0, 12)
    .map((line) => namedInline(line, recordName(records)).trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, 400);

/** Resting the pointer on a link to a page shows how that page begins. */
export function LinkPreview({ root }: { root: RefObject<ViewInstance | null> }) {
  const [over, setOver] = useState<Over | null>(null);
  useEffect(() => {
    const page = root.current as unknown as HTMLElement | null;
    if (!page || !window.matchMedia?.("(hover: hover)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let link: HTMLAnchorElement | null = null;
    const close = () => {
      clearTimeout(timer);
      link = null;
      setOver(null);
    };
    const move = (event: MouseEvent) => {
      const next = (event.target as HTMLElement).closest?.<HTMLAnchorElement>(".note-words a");
      if (next === link) return;
      if (!next || event.buttons) return link ? close() : undefined;
      close();
      const record = parseNoteRecordHref(next.getAttribute("href") ?? "");
      if (record?.kind !== "page") return;
      link = next;
      timer = setTimeout(() => {
        const corner = page.getBoundingClientRect();
        const rect = next.getBoundingClientRect();
        const above = rect.bottom + tallest > corner.bottom;
        setOver({
          id: record.id,
          left: Math.max(8, Math.min(rect.left - corner.left, corner.width - width - 8)),
          top: above ? rect.top - corner.top - 8 : rect.bottom - corner.top + 8,
          above,
        });
      }, wait);
    };
    page.addEventListener("mouseover", move);
    page.addEventListener("mouseleave", close);
    for (const kind of ["mousedown", "keydown", "scroll"]) page.addEventListener(kind, close, true);
    return () => {
      clearTimeout(timer);
      page.removeEventListener("mouseover", move);
      page.removeEventListener("mouseleave", close);
      for (const kind of ["mousedown", "keydown", "scroll"])
        page.removeEventListener(kind, close, true);
    };
  }, [root]);
  return over && <Card key={over.id} over={over} />;
}

function Card({ over }: { over: Over }) {
  const t = useTheme();
  const api = useAuth().session.api();
  const { data } = useQuery({
    queryKey: pageKey(over.id),
    queryFn: () => api.getNote(over.id),
    staleTime: 30_000,
    // The link still works without it.
    meta: { scopedReadFeedback: true },
  });
  const opening = data?.blocks.slice(0, 12) ?? [];
  const records = useNoteRecords(opening);
  if (!data) return null;
  const words = firstWords(data, records);
  return (
    <View
      pointerEvents="none"
      aria-hidden
      style={{
        position: "absolute",
        left: over.left,
        top: over.top,
        width,
        zIndex: 5,
        ...(over.above && { transform: [{ translateY: "-100%" }] }),
      }}
    >
      <DropdownSurface style={{ padding: 16, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <NoteIcon page={data} size={26} />
          <Text
            numberOfLines={1}
            style={{ color: t.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 }}
          >
            {noteTitle(data)}
          </Text>
        </View>
        {!!words && (
          <Text numberOfLines={6} style={{ color: t.secondary, fontSize: 14, lineHeight: 20 }}>
            {words}
          </Text>
        )}
      </DropdownSurface>
    </View>
  );
}
