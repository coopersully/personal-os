import type { Note, NoteSummary } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Line } from "react-native-svg";
import { useTheme, withAlpha } from "../../theme";
import { SectionTitle } from "../tasks/page-parts";
import { NoteIcon } from "./look";
import { openNote, wantsBeside } from "./open";
import { noteTitle } from "./queries";

/** More than this and the names lie over each other. The lists above have every page. */
export const mapLimit = 8;
const phoneLimit = 6;
const phone = 440;
/** With fewer, the lists already say it. */
const fewest = 3;
const height = 260;
const node = { width: 112, height: 62 };

/** The pages around one, each once: those that link here first, then those it leads to. */
export function neighbors(
  id: string,
  linked: readonly NoteSummary[],
  leads: readonly NoteSummary[],
  width = phone,
): NoteSummary[] {
  const found = new Map([...linked, ...leads].map((page) => [page.id, page]));
  found.delete(id);
  return [...found.values()].slice(0, width < phone ? phoneLimit : mapLimit);
}
/** Where each of `count` pages stands around the middle, starting at the top left. */
export function placesAround(count: number, width: number) {
  const across = Math.min(width, 640) / 2 - node.width / 2;
  const down = height / 2 - node.height / 2;
  return Array.from({ length: count }, (_, at) => {
    const turn = ((at + 0.5) / count) * 2 * Math.PI - Math.PI;
    return { x: width / 2 + Math.cos(turn) * across, y: height / 2 + Math.sin(turn) * down };
  });
}

/** A small map: this page in the middle, and every page one link away. */
export function NoteMap({
  note,
  linked,
  leads,
}: {
  note: Note;
  linked: readonly NoteSummary[];
  leads: readonly NoteSummary[];
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const around = neighbors(note.id, linked, leads, width || undefined);
  if (around.length < fewest) return null;
  const places = placesAround(around.length, width);
  return (
    <>
      <SectionTitle title="Map" />
      <View style={{ height }} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        {width > 0 && (
          <>
            <Svg width={width} height={height} style={{ position: "absolute" }}>
              {places.map(({ x, y }, at) => (
                <Line
                  key={around[at]?.id}
                  x1={width / 2}
                  y1={height / 2}
                  x2={x}
                  y2={y - 10}
                  stroke={withAlpha(t.ink, 0.16)}
                  strokeWidth={1.5}
                />
              ))}
            </Svg>
            <Spot page={note} x={width / 2} y={height / 2} size={38} />
            {places.map(({ x, y }, at) => {
              const page = around[at] as NoteSummary;
              return <Spot key={page.id} page={page} x={x} y={y} size={28} open />;
            })}
          </>
        )}
      </View>
    </>
  );
}

function Spot({
  page,
  x,
  y,
  size,
  open = false,
}: {
  page: NoteSummary;
  x: number;
  y: number;
  size: number;
  open?: boolean;
}) {
  const t = useTheme();
  const title = noteTitle(page);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={open ? `Open ${title}` : title}
      disabled={!open}
      onPress={(event) => openNote(page.id, wantsBeside(event))}
      style={({ pressed }) => ({
        position: "absolute",
        left: x - node.width / 2,
        top: y - size / 2 - 10,
        width: node.width,
        alignItems: "center",
        gap: 4,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {/* The page's color behind the tile keeps the line out of its corners. */}
      <View style={{ borderRadius: size * 0.28, backgroundColor: t.canvas }}>
        <NoteIcon page={page} size={size} />
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={{
          color: t.ink,
          fontSize: 13,
          fontWeight: open ? "500" : "600",
          backgroundColor: t.canvas,
          paddingHorizontal: 4,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
