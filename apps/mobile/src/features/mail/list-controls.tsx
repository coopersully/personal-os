import type { ManagedMailList } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { Field, ToggleRow } from "../../components/forms/form-rows";
import { FormSave } from "../../components/forms/form-save";
import { GlassSurface } from "../../components/glass-surface";
import { Icon, type IconName } from "../../components/icons";
import { KeyboardSheetBody } from "../../components/keyboard-scroll-view";
import { Modal } from "../../components/modal";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { useMail } from "./data";
import { FILED_VIEW } from "./rules";

type Editor = { mode: "create" | "edit" | "rename"; list?: ManagedMailList };
type Menu = { list: ManagedMailList; x: number; y: number };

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

export function MailListFilters({
  lists,
  filed = false,
  selected,
  choose,
}: {
  lists: ManagedMailList[];
  /** Offers the Filed chip, which lists what the plain inbox rules filed. */
  filed?: boolean;
  selected?: string | undefined;
  choose: (id: string) => void;
}) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState<Menu | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const { api, save, busy } = useSaveList();
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef(new Map<string, number>());
  useEffect(() => {
    if (selected)
      strip.current?.scrollTo({
        x: Math.max(0, (positions.current.get(selected) ?? 0) - 12),
        animated: true,
      });
  }, [selected]);
  function chip(list?: ManagedMailList | { id: string; title: string; builtIn: true }) {
    const id = list?.id ?? "";
    const editable = !!list && !("builtIn" in list);
    const active = id === (selected ?? "");
    return (
      <Pressable
        key={id}
        onLayout={(e) => {
          positions.current.set(id, e.nativeEvent.layout.x);
          if (id && selected === id)
            strip.current?.scrollTo({
              x: Math.max(0, e.nativeEvent.layout.x - 12),
              animated: true,
            });
        }}
        accessibilityRole="button"
        accessibilityLabel={list?.title ?? "All"}
        accessibilityState={{ selected: active }}
        accessibilityHint={editable ? "Touch and hold for list options" : undefined}
        onLongPress={
          list && !("builtIn" in list)
            ? (e) => setMenu({ list, x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })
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
            {list?.title ?? "All"}
          </Text>
        </View>
      </Pressable>
    );
  }
  function option(label: string, icon: IconName, action: () => void) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setMenu(null);
          action();
        }}
        style={{
          flexDirection: "row",
          gap: 10,
          alignItems: "center",
          minHeight: 44,
          paddingHorizontal: 12,
        }}
      >
        <Icon name={icon} color={t.ink} size={17} />
        <Text numberOfLines={1} style={{ color: t.ink, flexShrink: 1 }}>
          {label}
        </Text>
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
          {chip()}
          {filed && chip({ id: FILED_VIEW, title: "Filed", builtIn: true })}
          {lists.map((list) => chip(list))}
          {Platform.OS === "web" && add}
        </ScrollView>
        {/* Beside the strip, not at its end, where many lists would push it out of sight. */}
        {Platform.OS !== "web" && <View style={{ paddingRight: spacing.page }}>{add}</View>}
      </View>
      {menu && (
        <Modal transparent visible animationType="fade" onRequestClose={() => setMenu(null)}>
          <View style={{ flex: 1 }} accessibilityViewIsModal>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close list menu"
              onPress={() => setMenu(null)}
              style={{ position: "absolute", inset: 0 }}
            />
            <GlassSurface
              style={{
                position: "absolute",
                top: Math.max(insets.top + 8, Math.min(height - insets.bottom - 184, menu.y + 12)),
                left: Math.max(insets.left + 12, Math.min(menu.x - 70, width - insets.right - 218)),
                width: 206,
                borderRadius: 20,
                paddingVertical: 6,
                overflow: "hidden",
              }}
            >
              {option("Rename", "edit", () => setEditor({ mode: "rename", list: menu.list }))}
              {option("Edit details", "settings", () =>
                setEditor({ mode: "edit", list: menu.list }),
              )}
              {option(
                menu.list.agentManaged === false ? "Allow agent edits" : "Pause agent edits",
                "agent",
                () => {
                  if (!busy)
                    void save(
                      () =>
                        api.updateManagedMailList(menu.list.id, {
                          agentManaged: menu.list.agentManaged === false,
                        }),
                      () => {},
                    );
                },
              )}
            </GlassSurface>
          </View>
        </Modal>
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
