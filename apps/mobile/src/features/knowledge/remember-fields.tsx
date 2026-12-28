import type { KnowledgeOverviewMemory } from "@personal-os/domain";
import { Text, TextInput, View } from "react-native";
import { Section, ToggleRow } from "../../components/forms/form-rows";
import { RowTiles } from "../../components/forms/row-look";
import { useTheme } from "../../theme";
import { chipWrap, PageChip } from "../tasks/page-parts";
import { memoryAge } from "./presentation";

/** What a memory can be about, and the tag that files it there. */
const subjects = [
  { label: "A person", tag: "people" },
  { label: "A place", tag: "places" },
  { label: "Money", tag: "money" },
  { label: "A routine", tag: "routines" },
  { label: "Health", tag: "health" },
] as const;

/** Remember something: one large sentence, what it is about, and who may read it. */
export function RememberFields({
  text,
  onText,
  about,
  onAbout,
  isPrivate,
  onPrivate,
  heldPrivate,
  older,
  replacing,
  onReplace,
  disabled,
}: {
  /** Null while the person fills in one of the typed forms instead. */
  text: string | null;
  onText: (text: string) => void;
  about: string | null;
  onAbout: (tag: string | null) => void;
  isPrivate: boolean;
  onPrivate: (on: boolean) => void;
  /** The memory being replaced is private, so this one stays private too. */
  heldPrivate: boolean;
  /** A memory this one may correct. */
  older: KnowledgeOverviewMemory | undefined;
  replacing: boolean;
  onReplace: (on: boolean) => void;
  disabled: boolean;
}) {
  const t = useTheme();
  return (
    <>
      {text !== null && (
        <TextInput
          accessibilityLabel="What should nohmi remember?"
          value={text}
          onChangeText={onText}
          editable={!disabled}
          multiline
          autoFocus
          placeholder="Sam is my roommate"
          placeholderTextColor={t.secondary}
          maxFontSizeMultiplier={1.6}
          style={{
            color: t.ink,
            fontSize: 28,
            lineHeight: 34,
            fontWeight: "700",
            letterSpacing: -0.6,
            minHeight: 44,
            padding: 0,
          }}
        />
      )}
      <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={{ color: t.secondary, fontSize: 14 }}>
          About
        </Text>
        <View style={chipWrap}>
          {subjects.map(({ label, tag }) => (
            <PageChip
              key={tag}
              label={label}
              on={about === tag}
              disabled={disabled}
              onPress={() => onAbout(about === tag ? null : tag)}
            />
          ))}
        </View>
      </View>
      <RowTiles.Provider value>
        <Section>
          <ToggleRow
            icon="lock"
            label="Private"
            detail={
              heldPrivate ? "The memory it replaces is private" : "Agents only find it by searching"
            }
            value={isPrivate}
            onChange={onPrivate}
            disabled={disabled || heldPrivate}
          />
          {older && (
            <ToggleRow
              icon="refresh"
              label={`Replace “${older.statement}”`}
              detail={`Added ${memoryAge(older.createdAt)}`}
              value={replacing}
              onChange={onReplace}
              disabled={disabled}
            />
          )}
        </Section>
      </RowTiles.Provider>
    </>
  );
}
