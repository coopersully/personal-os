import { markdownToBlocks, mergeBlocks, type NoteBlock, noteLimits } from "@personal-os/domain";
import { useState } from "react";
import { Platform, TextInput, View } from "react-native";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { KeyboardSheetBody } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { useTheme } from "../../theme";
import { confirm } from "../tasks/ui";
import { codeText } from "./code-block";
import { keepIds, typedPlain } from "./editing";

/** The whole page as Markdown, for typing, pasting or fixing it in one go. */
export function MarkdownSheet({
  source,
  blocks,
  now,
  onDone,
  onClose,
}: {
  source: string;
  blocks: readonly NoteBlock[];
  /** The page as it is when this is done, which another device may have changed meanwhile. */
  now: () => readonly NoteBlock[];
  onDone: (blocks: NoteBlock[]) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const [text, setText] = useState(source);
  const [opened] = useState({ source, blocks });
  const changed = text !== opened.source;
  const close = () => {
    if (!changed) onClose();
    else
      confirm(
        "Leave without keeping your changes?",
        "What you changed in the Markdown is lost.",
        onClose,
        true,
      );
  };
  const done = () => {
    if (changed)
      onDone(mergeBlocks(opened.blocks, keepIds(opened.blocks, markdownToBlocks(text)), now()));
    onClose();
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: t.canvas, paddingTop: 20 }}>
        <SheetHeader title="Markdown" label="Cancel" onClose={close} />
        <KeyboardSheetBody contentContainerStyle={{ padding: 20, flexGrow: 1 }}>
          <TextInput
            accessibilityLabel="Page as Markdown"
            multiline
            scrollEnabled={false}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            smartInsertDelete={false}
            maxLength={noteLimits.pageText * 2}
            value={text}
            onChangeText={(next) => setText(Platform.OS === "ios" ? typedPlain(text, next) : next)}
            placeholder={"# Heading\n\n- [ ] To-do\n\n```ts\nconst answer = 42;\n```"}
            placeholderTextColor={t.secondary}
            textAlignVertical="top"
            style={[
              codeText,
              {
                color: t.ink,
                flexGrow: 1,
                minHeight: 320,
                padding: 0,
                outlineStyle: "none",
              } as object,
            ]}
          />
          <View style={{ height: 80 }} />
        </KeyboardSheetBody>
        <FormSaveSpace />
        <FormSave label="Done" workspace="notes" disabled={false} onPress={done} />
      </View>
    </Modal>
  );
}
