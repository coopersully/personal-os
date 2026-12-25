import { exampleHasScript, type NoteBlock, type NoteExample } from "@personal-os/domain";
import { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Dropdown } from "../../components/dropdown";
import { Icon, type IconName } from "../../components/icons";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { desktopServerOrigin, isDesktopHost } from "../shell/desktop-host";
import { copyText } from "./copy-text";
import { buildExample, type ExampleMessage } from "./example";
import { type CodeTone, codeLanguages, highlight, languageName } from "./highlight";
import { monospace } from "./inline-text";
import { Runner } from "./runner";

export const codeText = { fontFamily: monospace, fontSize: 14, lineHeight: 21 } as const;
type CodeBlock = Extract<NoteBlock, { type: "code" }>;

export function HighlightedCode({ text, language }: { text: string; language: string }) {
  const t = useTheme();
  const colors: Record<CodeTone, string> = {
    comment: t.secondary,
    string: t.success,
    keyword: t.dark ? "#c4a5ff" : "#7928ff",
    number: t.warning,
    name: t.information,
  };
  const spans = useMemo(() => highlight(text, language), [text, language]);
  return (
    <Text style={[codeText, { color: t.ink }]}>
      {spans.map((span, index) => (
        <Text
          // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one text have no other name.
          key={index}
          style={span.tone && { color: colors[span.tone] }}
        >
          {span.text}
        </Text>
      ))}
      {!text && "\u200b"}
    </Text>
  );
}

function SmallButton({
  label,
  icon,
  solid = false,
  busy = false,
  onPress,
}: {
  label: string;
  icon: IconName;
  solid?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const color = solid ? t.canvas : t.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        minHeight: 34,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        borderRadius: 17,
        backgroundColor: solid ? t.ink : "transparent",
        opacity: pressed || busy ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={15} color={color} />
      <Text maxFontSizeMultiplier={1.4} style={{ color, fontSize: 14, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The language, Copy, and the Run button of the last block of an example. */
export function CodeFoot({
  block,
  example,
  onLanguage,
  beforeRun,
  pageId,
}: {
  block: CodeBlock;
  example: NoteExample | undefined;
  onLanguage: (language: string) => void;
  /** Saves the page first, because an endless loop can freeze the window it runs in. */
  beforeRun: () => Promise<unknown>;
  pageId: string;
}) {
  const t = useTheme();
  const [run, setRun] = useState<{ html: string; turn: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [height, setHeight] = useState(120);
  const [lines, setLines] = useState<Extract<ExampleMessage, { type: "log" }>[]>([]);
  // What was run is not what is written any more, so its result goes.
  const code = JSON.stringify(example);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the code is what clears it.
  useEffect(() => {
    setRun(null);
    setLines([]);
  }, [code]);
  const start = async () => {
    if (!example) return;
    setBusy(true);
    try {
      await beforeRun();
      // The Mac app allows no scripts but its own, so the page opens where they can run.
      if (isDesktopHost() && exampleHasScript(example)) {
        const origin = await desktopServerOrigin();
        await Linking.openURL(`${origin}/notes/page?id=${encodeURIComponent(pageId)}`);
        return;
      }
      const built = await buildExample(example);
      setHeight(120);
      setLines("problem" in built ? [{ type: "log", level: "error", text: built.problem }] : []);
      setRun("html" in built ? { html: built.html, turn: (run?.turn ?? 0) + 1 } : null);
    } catch {
      actionToast("Couldn’t open your browser").error("Open this page in a browser to run it.");
    } finally {
      setBusy(false);
    }
  };
  const listen = (message: ExampleMessage) => {
    if (message.type === "height") setHeight(Math.max(80, Math.min(message.height, 560)));
    else setLines((now) => [...now.slice(-99), message]);
  };
  const known = codeLanguages.some(
    ({ value }) => languageName(value) === languageName(block.language),
  );
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, marginLeft: -12 }}>
        <Dropdown
          label={`Language, ${languageName(block.language)}`}
          menuLabel="Language"
          groups={[
            {
              id: "languages",
              items: codeLanguages.map(({ value, label }) => ({
                id: value || "plain",
                label,
                choice: "radio",
                selected: known && languageName(block.language) === label,
                onPress: () => onLanguage(value),
              })),
            },
          ]}
          style={{
            minHeight: touchTarget,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 12,
          }}
        >
          <Text maxFontSizeMultiplier={1.4} style={{ color: t.secondary, fontSize: 14 }}>
            {languageName(block.language)}
          </Text>
          <Chevron direction="down" size="text" />
        </Dropdown>
        <View style={{ flex: 1 }} />
        <SmallButton label="Copy" icon="copy" onPress={() => copyText(block.text)} />
        {example && (
          <SmallButton
            label={run ? "Run again" : "Run"}
            icon="play"
            solid
            busy={busy}
            onPress={() => void start()}
          />
        )}
      </View>
      {run && (
        <View
          style={{
            marginTop: 10,
            borderRadius: 12,
            borderCurve: "continuous",
            overflow: "hidden",
            borderWidth: 1,
            borderColor: t.line,
          }}
        >
          <Runner key={run.turn} html={run.html} height={height} onMessage={listen} />
        </View>
      )}
      {lines.length > 0 && (
        <ScrollView
          nestedScrollEnabled
          accessibilityLabel="Console"
          style={{
            maxHeight: 200,
            marginTop: 10,
            borderRadius: 12,
            backgroundColor: withAlpha(t.ink, 0.05),
          }}
          contentContainerStyle={{ padding: 12, gap: 4 }}
        >
          {lines.map((line, index) => (
            <Text
              // biome-ignore lint/suspicious/noArrayIndexKey: a console's lines only ever grow.
              key={index}
              selectable
              style={{
                fontFamily: monospace,
                fontSize: 13,
                color:
                  line.level === "error"
                    ? t.destructive
                    : line.level === "warn"
                      ? t.warning
                      : t.ink,
              }}
            >
              {line.text}
            </Text>
          ))}
        </ScrollView>
      )}
      {run && (
        <View style={{ flexDirection: "row", justifyContent: "flex-end", marginTop: 4 }}>
          <SmallButton
            label="Close result"
            icon="cancel"
            onPress={() => {
              setRun(null);
              setLines([]);
            }}
          />
        </View>
      )}
    </>
  );
}
