import { type NoteRecord, noteExamples } from "@personal-os/domain";
import { useMemo } from "react";
import { Pressable, View } from "react-native";
import { BlockRow, type BlockRowProps } from "./block-row";
import { useSnapshot } from "./data";
import { foldedBlocks, listNumbers } from "./editing";
import { LinkList } from "./link-list";
import type { NoteSession } from "./session";
import { SlashList } from "./toolbar";
import type { Editor } from "./use-editor";

/** The iPhone's page: each block drawn as it reads until the caret is in it. */
export function EditorBody({
  session,
  editor,
  records,
  readOnly = false,
  tops,
}: {
  session: NoteSession;
  editor: Editor;
  records: ReadonlyMap<string, NoteRecord> | undefined;
  readOnly?: boolean;
  tops?: BlockRowProps["tops"];
}) {
  const blocks = useSnapshot(session)?.blocks ?? [];
  const { active, leaving, caret, folded, picked, host } = editor;
  const numbers = useMemo(() => listNumbers(blocks), [blocks]);
  const hidden = useMemo(() => foldedBlocks(blocks, folded), [blocks, folded]);
  const examples = useMemo(() => noteExamples(blocks), [blocks]);
  return (
    <>
      {blocks.map((block, index) =>
        hidden.has(block.id) ? null : (
          <BlockRow
            key={block.id}
            block={block}
            pageId={session.id}
            number={numbers.get(block.id)}
            folded={folded.has(block.id)}
            field={!picked && !readOnly && (active === block.id || leaving === block.id)}
            caret={caret?.id === block.id ? caret : null}
            first={index === 0 && blocks.length === 1}
            picked={picked ? picked.has(block.id) : null}
            example={examples.get(block.id)}
            records={records}
            readOnly={readOnly}
            host={host}
            {...(tops && { tops })}
          />
        ),
      )}
      {!picked && !readOnly && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Write at the end of the page"
          onPress={editor.append}
          style={{ minHeight: blocks.length ? 140 : 240, cursor: "text" } as object}
        >
          <View />
        </Pressable>
      )}
    </>
  );
}

/** The lists `/`, `[[` and `@` open sit just above the keyboard, so nothing written is covered. */
export function EditorLists({ editor, pageId }: { editor: Editor; pageId: string }) {
  return (
    <>
      <SlashList editor={editor} />
      <LinkList editor={editor} pageId={pageId} />
    </>
  );
}
