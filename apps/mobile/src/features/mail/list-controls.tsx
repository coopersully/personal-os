import type { ManagedMailList } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useContext, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { type Anchor, DropdownMenu, touchAnchor } from "../../components/dropdown";
import { Field, ToggleRow } from "../../components/forms/form-rows";
import { FormSave } from "../../components/forms/form-save";
import { Icon } from "../../components/icons";
import { KeyboardSheetBody } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { managedMailKey, useMail } from "./data";
import { InboxControls } from "./inbox-controls";

type Editor = { mode: "create" | "edit" | "rename"; list?: ManagedMailList };
type Held = { list: ManagedMailList; anchor: Anchor };

function useSaveList() {
  const { api, owner } = useMail();
  const cache = useQueryClient();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  async function save(
    operation: () => Promise<ManagedMailList>,
    done: (list: ManagedMailList) => void,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const id = actionToast("Saving list…").loading();
    try {
      const result = await operation();
      await cache.invalidateQueries({ queryKey: ["mail", owner] });
      actionToast("List saved").success({ id });
      done(result);
    } catch {
      actionToast("Couldn’t save the list. Try again.").error({ id });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { api, save, busy };
}

export function MailListEditor({
  editor,
  close,
  saved,
}: {
  editor: Editor;
  close: () => void;
  saved: (list: ManagedMailList) => void;
}) {
  const t = useTheme();
  const { list, mode } = editor;
  const [title, setTitle] = useState(list?.title ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [agent, setAgent] = useState(list?.agentManaged ?? true);
  const [permanent, setPermanent] = useState(list?.retention === "permanent");
  const { api, save, busy } = useSaveList();
  const look = useRecordLook("mail_list", list?.id);
  function submit() {
    const fields = {
      title: title.trim(),
      description: description.trim(),
      agentManaged: agent,
      retention: permanent ? ("permanent" as const) : ("30_days" as const),
    };
    void save(
      () =>
        list
          ? api.updateManagedMailList(
              list.id,
              mode === "rename"
                ? { title: fields.title }
                : Object.fromEntries(
                    Object.entries(fields).filter(
                      ([key, value]) => list[key as keyof ManagedMailList] !== value,
                    ),
                  ),
            )
          : api.createManagedMailList(fields).then(async (created) => {
              await look.saveFor(created.id);
              return created;
            }),
      saved,
    );
  }
  return (
    <Modal
      visible
      presentationStyle="pageSheet"
      animationType="slide"
      onRequestClose={() => {
        if (!busy) close();
      }}
    >
      <SettingsAccentProvider workspace="mail">
        <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
          <SheetHeader
            title={mode === "create" ? "New list" : mode === "rename" ? "Rename list" : "Edit list"}
            onClose={close}
            disabled={busy}
          />
          <KeyboardSheetBody
            testID="mail-list-fields"
            contentContainerStyle={{ paddingHorizontal: spacing.page }}
          >
            <Field
              label="Name"
              compact={false}
              defaultValue={list?.title ?? ""}
              autoCorrect={false}
              onChangeText={setTitle}
              maxLength={120}
              autoFocus={mode !== "edit"}
            />
            {mode !== "rename" && (
              <>
                <LookRow
                  record={look}
                  name={title}
                  fallback="mail"
                  shape="round"
                  disabled={busy}
                  colorless
                />
                <Field
                  label="Description"
                  compact={false}
                  multiline
                  defaultValue={list?.description ?? ""}
                  onChangeText={setDescription}
                  maxLength={2000}
                />
                {(!list || list.kind === "custom") && (
                  <ToggleRow label="Keep permanently" value={permanent} onChange={setPermanent} />
                )}
                <ToggleRow label="Allow agent management" value={agent} onChange={setAgent} />
              </>
            )}
            <View style={{ height: 80 }} />
          </KeyboardSheetBody>
          <FormSave
            label={mode === "create" ? "Add list" : "Save changes"}
            disabled={busy || !title.trim()}
            onPress={submit}
          />
        </SafeAreaView>
      </SettingsAccentProvider>
    </Modal>
  );
}

/** The person's own lists, by name, without the ones that are off or have run out. */
export function useMailLists(enabled: boolean) {
  const { api, owner } = useMail();
  const managed = useQuery({
    queryKey: managedMailKey(owner),
    queryFn: () => api.getManagedMailState(),
    enabled: !!owner && enabled,
    meta: { scopedReadFeedback: true },
  });
  const lists =
    managed.data?.lists
      .filter(
        (list) => list.enabled && (!list.expiresAt || Date.parse(list.expiresAt) > Date.now()),
      )
      .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)) ?? [];
  return { managed, lists };
}

/** The one row that says which mail shows: the built-in views first, then the person's lists. */
export function MailFilters({ onChoose }: { onChoose?: () => void }) {
  const controls = useContext(InboxControls);
  const { lists } = useMailLists(!!controls);
  return (
    controls && (
      <MailListFilters
        views={controls.views}
        lists={lists}
        // One kind of update is still Updates.
        selected={controls.chosen.split(":")[0]}
        choose={(id) => {
          onChoose?.();
          controls.choose(id);
        }}
      />
    )
  );
}

export function MailListFilters({
  views,
  lists,
  selected,
  choose,
}: {
  /** The built-in views, which always come first. */
  views: readonly { id: string; title: string }[];
  lists: ManagedMailList[];
  selected?: string | undefined;
  choose: (id: string) => void;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  // The list stays known while its menu leaves.
  const [held, setHeld] = useState<Held | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const { api, save, busy } = useSaveList();
  // The chosen chip rests where the page's text starts.
  const lead = Platform.OS === "web" ? 12 : spacing.page;
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef(new Map<string, number>());
  useEffect(() => {
    // With nothing chosen the row rests at its start.
    strip.current?.scrollTo({
      x: selected ? Math.max(0, (positions.current.get(selected) ?? 0) - lead) : 0,
      animated: true,
    });
  }, [selected, lead]);
  function chip({ id, title }: { id: string; title: string }, list?: ManagedMailList) {
    const active = id === selected;
    return (
      <Pressable
        key={id}
        onLayout={(e) => {
          positions.current.set(id, e.nativeEvent.layout.x);
          // The chosen chip is in place as the row appears, so nothing slides past.
          if (active)
            strip.current?.scrollTo({
              x: Math.max(0, e.nativeEvent.layout.x - lead),
              animated: false,
            });
        }}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ selected: active }}
        accessibilityHint={list ? "Touch and hold for list options" : undefined}
        onLongPress={
          list
            ? (e) => {
                setHeld({ list, anchor: touchAnchor(e) });
                setMenuOpen(true);
              }
            : undefined
        }
        onPress={() => choose(id)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <View
          style={{
            borderRadius: 18,
            backgroundColor: active ? t.ink : t.surface,
            paddingVertical: 7,
            paddingHorizontal: 14,
          }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.6}
            style={{
              maxWidth: width * 0.65,
              fontSize: 14,
              fontWeight: "600",
              color: active ? t.canvas : t.ink,
            }}
          >
            {title}
          </Text>
        </View>
      </Pressable>
    );
  }
  const add = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="New list"
      onPress={() => setEditor({ mode: "create" })}
      style={{ minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "center" }}
    >
      <View
        style={{
          backgroundColor: t.surface,
          borderRadius: 18,
          width: 40,
          height: 32,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="add" size={16} color={t.secondary} />
      </View>
    </Pressable>
  );
  return (
    <>
      <View
        // On the phone the strip runs to both screen edges, so a chip leaves at the edge.
        style={{
          flexDirection: "row",
          alignItems: "center",
          ...(Platform.OS !== "web" && { marginHorizontal: -spacing.page }),
        }}
      >
        <ScrollView
          ref={strip}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerStyle={{
            gap: 8,
            alignItems: "center",
            ...(Platform.OS !== "web" && { paddingHorizontal: spacing.page }),
          }}
        >
          {views.map((view) => chip(view))}
          {lists.map((list) => chip(list, list))}
          {Platform.OS === "web" && add}
        </ScrollView>
        {/* Beside the strip, not at its end, where many lists would push it out of sight. */}
        {Platform.OS !== "web" && <View style={{ paddingRight: spacing.page }}>{add}</View>}
      </View>
      {held && (
        <DropdownMenu
          anchor={menuOpen ? held.anchor : null}
          label={`Options for ${held.list.title}`}
          onClose={() => setMenuOpen(false)}
          groups={[
            {
              id: "list",
              items: [
                {
                  id: "rename",
                  label: "Rename",
                  icon: "edit",
                  onPress: () => setEditor({ mode: "rename", list: held.list }),
                },
                {
                  id: "edit",
                  label: "Edit details",
                  icon: "settings",
                  onPress: () => setEditor({ mode: "edit", list: held.list }),
                },
                {
                  id: "agent",
                  label:
                    held.list.agentManaged === false ? "Allow agent edits" : "Pause agent edits",
                  icon: "agent",
                  disabled: busy,
                  onPress: () =>
                    void save(
                      () =>
                        api.updateManagedMailList(held.list.id, {
                          agentManaged: held.list.agentManaged === false,
                        }),
                      () => {},
                    ),
                },
              ],
            },
          ]}
        />
      )}
      {editor && (
        <MailListEditor
          editor={editor}
          close={() => setEditor(null)}
          saved={(l) => {
            setEditor(null);
            if (editor.mode === "create") choose(l.id);
          }}
        />
      )}
    </>
  );
}
