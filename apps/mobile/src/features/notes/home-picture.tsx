import {
  type Note,
  type NoteColor,
  type NoteKind,
  type NoteSummary,
  noteRecordHref,
  noteRecords,
} from "@personal-os/domain";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useDrawing } from "../../components/drawing";
import { step } from "../../components/drawing-steps";
import { KeyElement } from "../../components/motion";
import { type PictureProps, pictureOverlap, Sky, summaryArtHeight } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { useAuth } from "../auth/context";
import { cut, sheetLines, stoppedAt } from "./home-logic";
import { NoteIcon } from "./look";
import { openNote } from "./open";
import { readPlace } from "./places";
import { noteTitle, pageKey, useNoteRecords } from "./queries";

const palette = picturePalette.notes;
const paper = { fill: "#fffdf9", ink: "#202024", line: "#e4dccd", heading: "#c9bba2" };

type Sheet = {
  id: string;
  title: string;
  kind: NoteKind;
  icon: string | null;
  color: NoteColor | null;
  lines: ReturnType<typeof sheetLines>;
};
export type LastPage = { title: string; detail: string; page: Sheet; linked: Sheet[] };
const sheet = (note: Note): Sheet => ({
  id: note.id,
  title: noteTitle(note),
  kind: note.kind,
  icon: note.icon,
  color: note.color,
  lines: sheetLines(note.blocks),
});

/**
 * The page that changed last, and up to two pages it leads to. Undefined while it is being read,
 * and null when there is none to open on.
 */
export function useLastPage(rows: readonly NoteSummary[] | undefined): LastPage | null | undefined {
  const api = useAuth().session.api();
  const newest = rows?.reduce<{ id: string; at: string } | null>((best, row) => {
    const at =
      row.kind === "page"
        ? { id: row.id, at: row.updatedAt }
        : row.newest && { id: row.newest.id, at: row.newest.updatedAt };
    return at && (!best || at.at > best.at) ? at : best;
  }, null);
  const read = (id: string) => ({
    queryKey: pageKey(id),
    queryFn: () => api.getNote(id),
    // The list stands without the drawing.
    meta: { scopedReadFeedback: true },
  });
  const last = useQuery({ ...read(newest?.id ?? ""), enabled: !!newest });
  const note = last.data?.id === newest?.id ? last.data : undefined;
  const records = useNoteRecords(note?.blocks ?? []);
  const leads = noteRecords(note?.blocks ?? []).filter(
    (ref) =>
      ref.kind === "page" &&
      ref.id !== note?.id &&
      records?.get(noteRecordHref(ref))?.state === "ok",
  );
  const linked = useQueries({ queries: leads.slice(0, 2).map(({ id }) => read(id)) });
  if (!rows || (newest && last.isPending)) return undefined;
  if (!newest || !note || note.trashedAt) return null;
  const name = cut(noteTitle(note), 44);
  const stopped = stoppedAt(note.blocks, readPlace(note.id).at);
  const agent = note.editedBy === "agent";
  return {
    title: agent ? `Your agent changed ${name}` : `Pick up ${name} where you left off`,
    detail: stopped && !agent ? `You stopped at “${stopped}”` : cut(note.preview, 70),
    page: sheet(note),
    linked: linked.flatMap(({ data }) => (data && !data.trashedAt ? [sheet(data)] : [])),
  };
}

type Spot = { x: number; y: number; width: number; height: number; turn: number };
/** Where the sheets lie: the last page in the middle, and what it leads to on either side. */
const places = {
  phone: {
    width: 390,
    height: summaryArtHeight,
    page: { x: 118, y: 6, width: 154, height: 220, turn: 1.5 },
    linked: [
      { x: 14, y: 44, width: 112, height: 150, turn: -7 },
      { x: 264, y: 38, width: 112, height: 150, turn: 8 },
    ],
    strings: ["M70 60C96 14 130 14 160 40", "M230 40C260 12 296 14 320 52"],
  },
  wide: {
    width: 590,
    height: 340,
    page: { x: 188, y: 26, width: 210, height: 290, turn: 2 },
    linked: [
      { x: 18, y: 106, width: 152, height: 194, turn: -7 },
      { x: 420, y: 96, width: 152, height: 194, turn: 8 },
    ],
    strings: ["M94 118C140 34 200 22 260 62", "M340 60C400 20 460 30 496 104"],
  },
} as const;

function Paper({
  sheet: { title, lines, ...page },
  spot: { x, y, width, height, turn },
  out,
  onOpen,
}: {
  sheet: Sheet;
  spot: Spot;
  /** 0 while it is still behind the page in the middle, and 1 in its own place. */
  out: number;
  onOpen?: () => void;
}) {
  const small = width < 140;
  const side = small ? 12 : 18;
  return (
    <Pressable
      accessible={false}
      focusable={false}
      disabled={!onOpen}
      onPress={onOpen}
      style={{
        position: "absolute",
        left: x,
        top: y,
        width,
        height,
        overflow: "hidden",
        padding: side,
        borderRadius: small ? 11 : 14,
        borderCurve: "continuous",
        backgroundColor: paper.fill,
        opacity: Math.min(1, out * 2),
        boxShadow: "0px 14px 30px rgba(50,24,0,0.32)",
        transform: [{ translateY: (1 - out) * 26 }, { rotate: `${turn * out}deg` }],
      }}
    >
      <NoteIcon page={{ title, ...page }} size={small ? 20 : 24} />
      <Text
        allowFontScaling={false}
        numberOfLines={2}
        style={{
          color: paper.ink,
          fontSize: small ? 13 : 17,
          lineHeight: small ? 16 : 21,
          fontWeight: "700",
          letterSpacing: -0.3,
          marginTop: small ? 8 : 10,
          marginBottom: small ? 8 : 12,
        }}
      >
        {title}
      </Text>
      {lines.map(({ width: length, heading }, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: a line has no name but its place.
          key={index}
          style={{
            width: `${Math.round(length * 100)}%`,
            height: small ? 4 : 6,
            borderRadius: 3,
            marginTop: heading && index ? (small ? 6 : 8) : 0,
            marginBottom: small ? 6 : 9,
            backgroundColor: heading ? paper.heading : paper.line,
          }}
        />
      ))}
    </Pressable>
  );
}

/** The last page as a sheet of paper, tied to the pages it leads to. */
function Sheets({
  last,
  size,
  open = false,
}: {
  last: LastPage;
  size: keyof typeof places;
  open?: boolean;
}) {
  const progress = useDrawing(`note ${last.page.id}`);
  const place = places[size];
  const strings = step(progress, 0.6, 1);
  const opens = (id: string) => (open ? { onOpen: () => openNote(id) } : {});
  return (
    <>
      <Svg
        width={place.width}
        height={place.height}
        style={{ position: "absolute", opacity: strings * 0.75 }}
      >
        {last.linked.map((one, index) => (
          <Path
            key={one.id}
            d={place.strings[index] as string}
            fill="none"
            stroke="#ffd99a"
            strokeWidth={2}
          />
        ))}
      </Svg>
      {last.linked.map((one, index) => (
        <Paper
          key={one.id}
          sheet={one}
          spot={place.linked[index] as Spot}
          out={step(progress, 0.25, 0.8)}
          {...opens(one.id)}
        />
      ))}
      <Paper
        sheet={last.page}
        spot={place.page}
        out={step(progress, 0, 0.5)}
        {...opens(last.page.id)}
      />
    </>
  );
}

function OpenButton({ id }: { id: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => openNote(id)}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        minHeight: 44,
        marginTop: 18,
        paddingHorizontal: 22,
        borderRadius: 22,
        justifyContent: "center",
        backgroundColor: paper.fill,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={{ color: paper.ink, fontSize: 16, fontWeight: "600" }}
      >
        Open
      </Text>
    </Pressable>
  );
}

/** The picture at the top of Notes on iPhone. */
export const lastPagePicture = (last: LastPage | undefined): PictureProps => ({
  palette,
  title: last?.title ?? "Loading notes",
  waiting: !last,
  detail: last?.detail,
  ...(last && { actions: <OpenButton id={last.page.id} /> }),
  art: last ? <Sheets last={last} size="phone" /> : null,
  views: true,
  artHeight: places.phone.height,
  ...(last && {
    spots: () =>
      [last.page, ...last.linked].map(({ id, title }, index) => {
        const { x, y, width, height } = [places.phone.page, ...places.phone.linked][index] as Spot;
        return { id, label: `Open ${title}`, x, y, width, height, onPress: () => openNote(id) };
      }),
  }),
});

/** The same in a browser and on the Mac, with the words beside the drawing where there is room. */
export function LastPageBanner({ last }: { last: LastPage | undefined }) {
  const [width, setWidth] = useState(useWindowDimensions().width);
  const beside = width >= 960;
  // Room for the words shrinks before they go under the drawing.
  const large = width >= 1120;
  const size = width >= 620 ? "wide" : "phone";
  const { height, width: across } = places[size];
  return (
    <View
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={{
        overflow: "hidden",
        paddingBottom: pictureOverlap,
        ...(beside
          ? { flexDirection: "row", alignItems: "center", paddingHorizontal: 48 }
          : { paddingTop: 28, paddingHorizontal: 20 }),
      }}
    >
      <Sky palette={palette} />
      <KeyElement ready={!!last} style={beside ? { flex: 1, paddingRight: 24 } : {}}>
        {last && (
          <>
            <Text
              accessibilityRole="header"
              style={{
                color: palette.ink,
                fontSize: beside ? (large ? 44 : 34) : 33,
                lineHeight: beside ? (large ? 48 : 38) : 37,
                fontWeight: "700",
                letterSpacing: large ? -1.4 : -0.9,
              }}
            >
              {last.title}
            </Text>
            {!!last.detail && (
              <Text style={{ color: palette.ink, fontSize: 17, lineHeight: 24, marginTop: 12 }}>
                {last.detail}
              </Text>
            )}
            <OpenButton id={last.page.id} />
          </>
        )}
      </KeyElement>
      <View
        aria-hidden
        style={{
          width: across,
          maxWidth: "100%",
          height,
          flexShrink: 0,
          alignSelf: "center",
        }}
      >
        {last && <Sheets last={last} size={size} open />}
      </View>
    </View>
  );
}
