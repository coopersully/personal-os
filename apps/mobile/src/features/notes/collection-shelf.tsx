import type { NoteField, NoteSummary } from "@personal-os/domain";
import { Text, View } from "react-native";
import { HoldPressable } from "../../components/hold-pressable";
import { useTheme, withAlpha } from "../../theme";
import { factsOf } from "./field-logic";
import { NoteIcon, useNoteTint } from "./look";
import { useNoteActions } from "./note-rows";
import { openNote, wantsBeside } from "./open";
import { Picture } from "./picture";
import { noteTitle } from "./queries";

const gap = 16;

/** Every page as a card in its own color, as many beside each other as fit. */
export function CollectionShelf({
  pages,
  fields,
  width,
}: {
  pages: readonly NoteSummary[];
  fields: readonly NoteField[];
  width: number;
}) {
  const beside = Math.max(2, Math.floor((width + gap) / (190 + gap)));
  const each = Math.floor((width - gap * (beside - 1)) / beside);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: gap, rowGap: 22 }}>
      {width > 0 &&
        pages.map((page) => <Card key={page.id} page={page} fields={fields} width={each} />)}
    </View>
  );
}

function Card({
  page,
  fields,
  width,
}: {
  page: NoteSummary;
  fields: readonly NoteField[];
  width: number;
}) {
  const t = useTheme();
  const tint = useNoteTint(page.color);
  const { actions, sheet } = useNoteActions(page);
  const title = noteTitle(page);
  const facts = factsOf(page, fields).slice(0, 3);
  return (
    <>
      <HoldPressable
        name={title}
        hold={actions}
        accessibilityRole="button"
        accessibilityLabel={`Open ${title}`}
        accessibilityValue={{ text: facts.join(", ") }}
        onPress={(event) => openNote(page.id, wantsBeside(event))}
        style={({ pressed }) => ({ width, gap: 9, opacity: pressed ? 0.7 : 1 })}
      >
        <View
          style={{
            height: Math.round(Math.min(190, width * 0.86)),
            borderRadius: 18,
            borderCurve: "continuous",
            overflow: "hidden",
            backgroundColor: withAlpha(tint, t.dark ? 0.26 : 0.16),
          }}
        >
          {page.cover && (
            <View style={{ flex: 1 }}>
              <Picture file={page.cover} label="" />
            </View>
          )}
          <View
            style={{
              flex: page.cover ? undefined : 1,
              padding: page.cover ? 12 : 14,
              justifyContent: "space-between",
            }}
          >
            {!page.cover && <NoteIcon page={page} size={38} />}
            <Text
              numberOfLines={page.cover ? 1 : 3}
              maxFontSizeMultiplier={1.4}
              style={{
                color: t.ink,
                // A long word fits a small card whole.
                fontSize: width < 160 ? 16 : 19,
                lineHeight: width < 160 ? 20 : 23,
                fontWeight: "700",
                letterSpacing: -0.4,
              }}
            >
              {title}
            </Text>
          </View>
        </View>
        {facts.length > 0 && (
          <Text
            numberOfLines={2}
            maxFontSizeMultiplier={1.6}
            style={{ color: t.secondary, fontSize: 14, lineHeight: 19, paddingHorizontal: 2 }}
          >
            {facts.join(" · ")}
          </Text>
        )}
      </HoldPressable>
      {sheet}
    </>
  );
}
