import {
  hasBlockText,
  mainTab,
  type NoteBlock,
  type NoteExample,
  type NoteRecord,
  noteLimits,
  noteRecordHref,
  plainInline,
} from "@personal-os/domain";
import { memo, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  type StyleProp,
  Text,
  TextInput,
  type TextInputInstance,
  type TextLayoutEvent,
  type TextStyle,
  View,
} from "react-native";
import { Chevron } from "../../components/chevron";
import { hairline } from "../../components/hairline";
import { useHoldMenu } from "../../components/hold-menu";
import { Icon } from "../../components/icons";
import { Pop } from "../../components/motion";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { tabular, touchTarget, useTheme, withAlpha, workspaceColor } from "../../theme";
import { indentWidth, lookOf, space, styleOf } from "./block-look";
import { CodeFoot, codeText, HighlightedCode } from "./code-block";
import { CollectionOnPage } from "./collection";
import type { Caret, Selection } from "./editing";
import { type FieldKeys, fieldKeys } from "./field-keys";
import { InlineText, WrittenText } from "./inline-text";
import { PictureBlock } from "./picture";
import { isCollection, RecordCard } from "./record-block";
import { TableBlockView } from "./table-block";
import { tappedCharacter } from "./tap";

/** What a block asks of the page it is on. The page keeps one of these for its whole life. */
export type BlockHost = FieldKeys & {
  open: (id: string, shown: number | null) => void;
  type: (id: string, text: string) => void;
  select: (id: string, selection: Selection) => void;
  focused: (id: string) => void;
  blurred: (id: string) => void;
  check: (id: string) => void;
  fold: (id: string) => void;
  language: (id: string, language: string) => void;
  table: (id: string, rows: string[][]) => void;
  caption: (id: string, caption: string) => void;
  /** Shows a collection's pages in one of its views, or null for one row. */
  show: (id: string, view: string | null) => void;
  pick: (id: string) => void;
  menu: (block: NoteBlock) => RowAction[];
  save: () => Promise<unknown>;
};

/** A line as it is read aloud, without its Markdown marks. */
const plainWords = (block: NoteBlock) =>
  block.type === "image"
    ? block.caption
    : !hasBlockText(block)
      ? ""
      : block.type === "code"
        ? block.text
        : plainInline(block.text);
const hints: Partial<Record<NoteBlock["type"], string>> = {
  heading: "Heading",
  todo: "To-do",
  bullet: "List",
  number: "List",
  toggle: "Section",
  quote: "Quote",
  code: "Code",
};

function BlockField({
  id,
  text,
  style,
  hint,
  code,
  caret,
  host,
}: {
  id: string;
  text: string;
  style: StyleProp<TextStyle>;
  hint: string;
  code: boolean;
  caret: Caret | null;
  host: BlockHost;
}) {
  const t = useTheme();
  const field = useRef<TextInputInstance>(null);
  const [cuts, setCuts] = useState(0);
  // On iPhone the words in the field look like they will while they are written. Code stays code.
  const plain = code || Platform.OS === "web";
  useLayoutEffect(() => {
    if (!caret || !field.current) return;
    field.current.focus();
    const input = field.current as unknown as {
      setSelection?: (start: number, end: number) => void;
      setSelectionRange?: (start: number, end: number) => void;
    };
    (input.setSelectionRange ?? input.setSelection)?.call(input, caret.at, caret.end ?? caret.at);
  }, [caret]);
  return (
    <TextInput
      // A line that is full keeps what it had, and the field has to be told so.
      key={cuts}
      autoFocus={cuts > 0}
      ref={field}
      multiline
      scrollEnabled={false}
      accessibilityLabel={hint || "Text"}
      {...(plain ? { value: text } : { children: <WrittenText source={text} /> })}
      placeholder={hint}
      placeholderTextColor={withAlpha(t.ink, 0.32)}
      selectionColor={t.notes}
      onChangeText={(next) => {
        host.type(id, next);
        if (!plain && next.length > noteLimits.blockText && !next.includes("\n"))
          setCuts((now) => now + 1);
      }}
      onSelectionChange={({ nativeEvent }) => host.select(id, nativeEvent.selection)}
      onFocus={() => host.focused(id)}
      onBlur={() => host.blurred(id)}
      {...(code && { autoCorrect: false, autoCapitalize: "none", spellCheck: false })}
      {...fieldKeys({ id, code, host })}
      style={[
        style,
        {
          padding: 0,
          paddingTop: 0,
          paddingBottom: 0,
          margin: 0,
          borderWidth: 0,
          textAlignVertical: "top",
        },
      ]}
    />
  );
}

function Lead({
  block,
  number,
  folded,
  disabled,
  host,
}: {
  block: NoteBlock;
  number: number | undefined;
  folded: boolean;
  disabled: boolean;
  host: BlockHost;
}): ReactNode {
  const t = useTheme();
  const line = { height: 27, alignItems: "center", justifyContent: "center" } as const;
  switch (block.type) {
    case "bullet":
      return (
        <View style={[line, { width: indentWidth }]}>
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              ...(block.indent % 2
                ? { borderWidth: 1.5, borderColor: t.ink }
                : { backgroundColor: t.ink }),
            }}
          />
        </View>
      );
    case "number":
      return (
        <View style={[line, { minWidth: indentWidth, paddingRight: 6 }]}>
          <Text style={{ color: t.ink, fontSize: 17, ...tabular }}>{number}.</Text>
        </View>
      );
    case "todo":
      return (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={plainWords(block) || "To-do"}
          accessibilityState={{ checked: block.checked, disabled }}
          aria-checked={block.checked}
          disabled={disabled}
          onPress={() => host.check(block.id)}
          hitSlop={{ top: 9, bottom: 9, left: 12, right: 6 }}
          style={{ width: indentWidth + 4, height: 27, justifyContent: "center" }}
        >
          <Pop
            on={block.checked}
            style={{
              width: 22,
              height: 22,
              borderRadius: 7,
              borderCurve: "continuous",
              alignItems: "center",
              justifyContent: "center",
              borderWidth: block.checked ? 0 : 2,
              borderColor: withAlpha(t.ink, 0.28),
              backgroundColor: block.checked ? t.notes : "transparent",
            }}
          >
            {block.checked && <Icon name="save" size={14} color={t.white} />}
          </Pop>
        </Pressable>
      );
    case "toggle":
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${folded ? "Open" : "Fold"} ${plainWords(block) || "section"}`}
          accessibilityState={{ expanded: !folded }}
          aria-expanded={!folded}
          onPress={() => host.fold(block.id)}
          hitSlop={{ top: 9, bottom: 9, left: 12, right: 6 }}
          style={[line, { width: indentWidth }]}
        >
          <Chevron direction={folded ? "right" : "down"} size="text" />
        </Pressable>
      );
    default:
      return null;
  }
}

export type BlockRowProps = {
  block: NoteBlock;
  pageId: string;
  number: number | undefined;
  folded: boolean;
  /** Drawn as a field. The one being left stays a field until the next has the keyboard. */
  field: boolean;
  /** Where to put the caret. A new object each time it should move. */
  caret: Caret | null;
  /** Only the first line of an empty page says what to do. */
  first: boolean;
  /** Null while nothing is being selected. */
  picked: boolean | null;
  example: NoteExample | undefined;
  records: ReadonlyMap<string, NoteRecord> | undefined;
  readOnly: boolean;
  host: BlockHost;
  /** How far down the page each heading is, for the list of them. */
  tops?: RefObject<Map<string, number>>;
};

export const BlockRow = memo(function BlockRow({
  block,
  pageId,
  number,
  folded,
  field,
  caret,
  first,
  picked,
  example,
  records,
  readOnly,
  host,
  tops,
}: BlockRowProps) {
  const t = useTheme();
  const lines = useRef<TextLayoutEvent["nativeEvent"]["lines"] | null>(null);
  const selecting = picked !== null;
  const words = plainWords(block);
  const name = words || hints[block.type] || "Line";
  const record = block.type === "record" ? records?.get(noteRecordHref(block.record)) : undefined;
  const shown = block.type === "record" && isCollection(record) ? (block.show ?? null) : undefined;
  const [captioning, setCaptioning] = useState(false);
  const actions =
    readOnly || selecting
      ? undefined
      : [
          ...(shown === undefined
            ? []
            : [
                {
                  id: "show",
                  label: shown ? "Show as one line" : "Show its pages",
                  icon: shown ? ("divider" as const) : ("grid" as const),
                  onPress: () => host.show(block.id, shown ? null : mainTab),
                },
              ]),
          ...(block.type === "image" && !block.caption
            ? [
                {
                  id: "caption",
                  label: "Add caption",
                  icon: "text" as const,
                  onPress: () => setCaptioning(true),
                },
              ]
            : []),
          ...host.menu(block),
        ];
  const { props: holding, menu, held } = useHoldMenu(name.slice(0, 60), actions);
  const more = actions && ["record", "divider", "image"].includes(block.type) && (
    <RowActions label="Actions" placement="header" color={t.secondary} actions={actions} />
  );

  let body: ReactNode;
  if (!hasBlockText(block)) {
    body =
      block.type === "record" && shown ? (
        <CollectionOnPage
          id={block.record.id}
          name={record?.state === "ok" ? record.title : ""}
          show={shown}
          readOnly={readOnly || selecting}
          onShow={(view) => host.show(block.id, view)}
        />
      ) : block.type === "record" ? (
        <Pressable {...holding} disabled={!actions} accessible={false} style={{ flex: 1 }}>
          <RecordCard reference={block.record} record={record} disabled={selecting} />
        </Pressable>
      ) : block.type === "table" ? (
        <TableBlockView
          block={block}
          disabled={readOnly || selecting}
          actions={actions ?? []}
          onChange={(rows) => host.table(block.id, rows)}
        />
      ) : block.type === "image" ? (
        <Pressable {...holding} disabled={!actions} accessible={false} style={{ flex: 1 }}>
          <PictureBlock
            block={block}
            readOnly={readOnly || selecting}
            captioning={captioning}
            onCaption={(caption) => host.caption(block.id, caption)}
            onDone={() => setCaptioning(false)}
          />
        </Pressable>
      ) : (
        <Pressable
          {...holding}
          accessibilityLabel="Divider"
          style={{ flex: 1, height: touchTarget, justifyContent: "center" }}
        >
          <View style={{ height: hairline, backgroundColor: withAlpha(t.ink, 0.16) }} />
        </Pressable>
      );
  } else {
    const code = block.type === "code";
    const done = block.type === "todo" && block.checked;
    const style: TextStyle = {
      ...(code ? codeText : styleOf(block)),
      color: done ? t.secondary : block.type === "quote" ? workspaceColor(t, "notes") : t.ink,
      ...(done && { textDecorationLine: "line-through" }),
    };
    const text = field ? (
      <BlockField
        id={block.id}
        text={block.text}
        style={style}
        hint={hints[block.type] ?? (first ? "Start writing, or type / to add something" : "")}
        code={code}
        caret={caret}
        host={host}
      />
    ) : (
      <Pressable
        {...holding}
        accessibilityRole={block.type === "heading" ? "header" : readOnly ? "text" : undefined}
        accessibilityLabel={words || hints[block.type] || "Empty line"}
        accessibilityHint={readOnly || selecting ? undefined : "Edits this line"}
        disabled={readOnly || selecting}
        onPress={(event) => host.open(block.id, tappedCharacter(event, lines.current))}
        style={{ cursor: "text", opacity: held ? 0.6 : 1 } as object}
      >
        {code ? (
          <HighlightedCode text={block.text} language={block.language} />
        ) : words || !first ? (
          <InlineText
            source={block.text}
            style={style}
            records={records}
            onTextLayout={({ nativeEvent }) => {
              lines.current = nativeEvent.lines;
            }}
          />
        ) : (
          <Text style={[style, { color: withAlpha(t.ink, 0.32) }]}>
            Start writing, or type / to add something
          </Text>
        )}
      </Pressable>
    );
    body = code ? (
      <View
        style={{
          flex: 1,
          minWidth: 0,
          borderRadius: 14,
          borderCurve: "continuous",
          backgroundColor: t.surface,
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: 6,
        }}
      >
        {text}
        <CodeFoot
          block={block}
          example={example}
          pageId={pageId}
          beforeRun={host.save}
          onLanguage={(language) => host.language(block.id, language)}
        />
      </View>
    ) : (
      <View style={{ flex: 1, minWidth: 0, paddingLeft: block.type === "quote" ? indentWidth : 0 }}>
        {text}
      </View>
    );
  }
  const [above, below] = space(lookOf(block));
  const row = (
    <View
      pointerEvents={selecting ? "none" : "auto"}
      {...(tops &&
        block.type === "heading" && {
          onLayout: ({ nativeEvent }: LayoutChangeEvent) =>
            tops.current.set(block.id, nativeEvent.layout.y),
        })}
      style={{
        flex: selecting ? 1 : undefined,
        flexDirection: "row",
        alignItems: "flex-start",
        paddingLeft: block.indent * indentWidth,
        paddingTop: above,
        paddingBottom: below,
      }}
    >
      <Lead
        block={block}
        number={number}
        folded={folded}
        disabled={readOnly || selecting}
        host={host}
      />
      {body}
      {more}
      {menu}
    </View>
  );
  if (!selecting) return row;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`Select ${name}`}
      accessibilityState={{ checked: picked }}
      aria-checked={picked}
      onPress={() => host.pick(block.id)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        borderRadius: 10,
        backgroundColor: picked ? withAlpha(t.notes, 0.14) : "transparent",
      }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          marginLeft: 6,
          borderRadius: 11,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: picked ? 0 : 2,
          borderColor: withAlpha(t.ink, 0.22),
          backgroundColor: picked ? t.notes : "transparent",
        }}
      >
        {picked && <Icon name="save" size={14} color={t.white} />}
      </View>
      {row}
    </Pressable>
  );
});
