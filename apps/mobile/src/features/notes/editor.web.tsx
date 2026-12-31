import {
  type NoteBlock,
  type NoteExample,
  type NoteRecord,
  noteExamples,
} from "@personal-os/domain";
import { memo, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Pressable, View, type ViewInstance } from "react-native";
import { useTheme } from "../../theme";
import { BlockRow, type BlockRowProps } from "./block-row";
import { CodeFoot } from "./code-block";
import { useSnapshot } from "./data";
import { AddressField } from "./rich/address-field";
import { LineHandle } from "./rich/line-handle";
import { ListPlace } from "./rich/list-place";
import { pageStyle } from "./rich/style";
import type { NoteSession } from "./session";
import type { Editor } from "./use-editor.web";

/** Runnable examples, found again only when some code changed and not at every letter of a line. */
function useExamples(blocks: readonly NoteBlock[]) {
  const last = useRef<{ blocks: readonly NoteBlock[]; found: Map<string, NoteExample> } | null>(
    null,
  );
  const old = last.current?.blocks;
  const same =
    old?.length === blocks.length &&
    blocks.every((block, index) => {
      const before = old[index] as NoteBlock;
      return block === before || (block.type === before.type && block.type !== "code");
    });
  const found = same && last.current ? last.current.found : noteExamples(blocks);
  last.current = { blocks, found };
  return found;
}

/** What React draws inside the page: what is under code, a record, a table or a divider. */
const IslandBody = memo(function IslandBody({
  block,
  pageId,
  host,
  records,
  example,
  readOnly,
}: Pick<BlockRowProps, "block" | "pageId" | "host" | "records" | "example" | "readOnly">) {
  if (block.type === "code")
    return (
      <CodeFoot
        block={block}
        example={example}
        pageId={pageId}
        beforeRun={host.save}
        onLanguage={(language) => host.language(block.id, language)}
      />
    );
  return (
    <BlockRow
      block={block}
      pageId={pageId}
      number={undefined}
      folded={false}
      field={false}
      caret={null}
      first={false}
      picked={null}
      example={undefined}
      records={records}
      readOnly={readOnly}
      host={host}
    />
  );
});

/** A page's lines, written on as they read. Records, tables and code keep their own controls. */
export function EditorBody({
  session,
  editor: shared,
  records,
  readOnly = false,
}: {
  session: NoteSession;
  editor: Omit<Editor, "page">;
  records: ReadonlyMap<string, NoteRecord> | undefined;
  readOnly?: boolean;
}) {
  const t = useTheme();
  const editor = shared as Editor;
  const { page } = editor;
  const place = useRef<ViewInstance>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a theme is new each time, and light or dark.
  const css = useMemo(() => pageStyle(t), [t.dark]);
  useLayoutEffect(() => page.setReadOnly(readOnly), [page, readOnly]);
  useLayoutEffect(() => page.mount(place.current as unknown as HTMLElement), [page]);
  const islands = useSyncExternalStore(page.subscribeIslands, page.readIslands, page.readIslands);
  const blocks = useSnapshot(session)?.blocks ?? [];
  const examples = useExamples(blocks);
  return (
    <>
      <style>{css}</style>
      <View style={{ zIndex: 1 }}>
        <View ref={place} />
        {islands.map((island) =>
          createPortal(
            <IslandBody
              block={island.block}
              pageId={session.id}
              host={editor.host}
              records={island.block.type === "code" ? undefined : records}
              example={examples.get(island.block.id)}
              readOnly={readOnly}
            />,
            island.dom,
            island.key,
          ),
        )}
        {!readOnly && (
          <>
            <LineHandle page={page} />
            <ListPlace editor={editor} pageId={session.id} />
            {editor.address && <AddressField page={page} address={editor.address} />}
          </>
        )}
      </View>
      {!readOnly && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Write at the end of the page"
          onPress={editor.append}
          style={{ minHeight: blocks.length ? 140 : 240, cursor: "text" } as object}
        />
      )}
    </>
  );
}

/** In a browser the lists open under the words instead, inside the page. */
export const EditorLists = (_props: { editor: Omit<Editor, "page" | "address">; pageId: string }) =>
  null;
