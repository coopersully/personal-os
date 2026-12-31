import { useLayoutEffect, useRef, useState } from "react";
import { View, type ViewInstance } from "react-native";
import { LinkList } from "../link-list";
import { SlashList } from "../toolbar";
import type { Editor } from "../use-editor.web";

/** Holds the lists `/`, `[[` and `@` open, right under the words that opened them. */
export function ListPlace({ editor, pageId }: { editor: Editor; pageId: string }) {
  const { page, slash, linking } = editor;
  const box = useRef<ViewInstance>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const from = slash?.from ?? linking?.from;
  useLayoutEffect(() => {
    if (from === undefined) return setAt(null);
    setAt(page.placeUnder(from, box.current as unknown as HTMLElement));
  }, [page, from]);
  return (
    <View
      ref={box}
      style={{ position: "absolute", left: at?.left ?? 0, top: at?.top ?? 0, zIndex: 3 }}
    >
      {at && (
        <>
          <SlashList editor={editor} />
          <LinkList editor={editor} pageId={pageId} />
        </>
      )}
    </View>
  );
}
