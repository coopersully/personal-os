import { type ReactNode, useEffect, useRef } from "react";
import { Platform, Pressable, ScrollView, View, type ViewInstance } from "react-native";
import {
  Dropdown,
  type DropdownGroup,
  DropdownRowFace,
  DropdownSurface,
} from "../../components/dropdown";
import { Icon, type IconName } from "../../components/icons";
import { useTheme } from "../../theme";
import {
  type AddChoice,
  findChoices,
  objectChoices,
  recordChoices,
  shapeChoices,
} from "./add-menu";
import type { Editor } from "./use-editor";

const size = 44;
/** A press on the bar must not take the keyboard from the line being written. */
const keepsFocus =
  Platform.OS === "web"
    ? { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() }
    : {};

function BarButton({
  label,
  icon,
  disabled = false,
  onPress,
}: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.3 : pressed ? 0.5 : 1,
      })}
    >
      <Icon name={icon} size={20} color={t.ink} />
    </Pressable>
  );
}

function BarMenu({
  label,
  icon,
  groups,
  editor,
}: {
  label: string;
  icon: IconName;
  groups: readonly DropdownGroup[];
  editor: Editor;
}) {
  const t = useTheme();
  return (
    <Dropdown
      label={label}
      groups={groups}
      onOpen={editor.hold}
      onClosed={editor.release}
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name={icon} size={20} color={t.ink} />
    </Dropdown>
  );
}

function Bar({ children, end }: { children: ReactNode; end?: ReactNode }) {
  const t = useTheme();
  const web = Platform.OS === "web";
  return (
    <View
      {...(keepsFocus as object)}
      accessibilityRole="toolbar"
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 6,
        backgroundColor: t.surface,
        ...(web
          ? {
              alignSelf: "center",
              maxWidth: "96%",
              borderRadius: 24,
              marginBottom: 14,
              paddingVertical: 2,
              boxShadow: `0px 6px 24px rgba(0,0,0,${t.dark ? 0.45 : 0.14})`,
            }
          : {}),
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        style={{ flexShrink: 1, flexGrow: web ? 0 : 1 }}
      >
        {children}
      </ScrollView>
      {end}
    </View>
  );
}

const items = (choices: readonly AddChoice[], editor: Editor) =>
  choices.map((choice) => ({
    id: choice.id,
    label: choice.label,
    icon: choice.icon,
    iconScale: choice.iconScale,
    onPress: () => editor.add(choice),
  }));

/** The bar above the keyboard while a line is open, or while lines are selected. */
export function EditorBar({ editor, blockMenu }: { editor: Editor; blockMenu: DropdownGroup[] }) {
  const { picked } = editor;
  if (picked) {
    const none = !picked.size;
    const { copy, move, remove, done } = editor.picking;
    return (
      <Bar end={<BarButton label="Done selecting" icon="save" onPress={done} />}>
        <BarButton label="Copy selected" icon="copy" disabled={none} onPress={() => copy(picked)} />
        <BarButton
          label="Move selected up"
          icon="arrowUp"
          disabled={none}
          onPress={() => move(picked, -1)}
        />
        <BarButton
          label="Move selected down"
          icon="arrowDown"
          disabled={none}
          onPress={() => move(picked, 1)}
        />
        <BarButton
          label="Delete selected"
          icon="trash"
          disabled={none}
          onPress={() => remove(picked)}
        />
      </Bar>
    );
  }
  if (!editor.active) return null;
  return (
    <Bar
      end={
        Platform.OS === "web" ? null : (
          <BarButton label="Done writing" icon="keyboard" onPress={editor.stop} />
        )
      }
    >
      <BarMenu
        label="Add"
        icon="add"
        editor={editor}
        groups={[
          { id: "shapes", items: items(shapeChoices, editor) },
          { id: "objects", items: items(objectChoices, editor) },
          { id: "records", title: "From nohmi", items: items(recordChoices, editor) },
        ]}
      />
      <BarButton label="To-do" icon="check" onPress={editor.todo} />
      <BarButton label="Bold" icon="bold" onPress={() => editor.mark("**")} />
      <BarButton label="Italic" icon="italic" onPress={() => editor.mark("*")} />
      <BarButton label="Link" icon="link" onPress={editor.link} />
      <BarButton label="Move left" icon="outdent" onPress={() => editor.indent(-1)} />
      <BarButton label="Move right" icon="indent" onPress={() => editor.indent(1)} />
      <BarButton label="Undo" icon="undo" onPress={() => editor.undo("undo")} />
      <BarButton label="Redo" icon="redo" onPress={() => editor.undo("redo")} />
      <BarMenu label="Line actions" icon="more" editor={editor} groups={blockMenu} />
    </Bar>
  );
}

/**
 * What `/` offers: under the line it was typed on in a browser, and just above the keyboard on
 * iPhone, so nothing being written is covered.
 */
export function SlashList({ editor }: { editor: Editor }) {
  const { slash } = editor;
  const list = useRef<ViewInstance>(null);
  const open = !!slash;
  useEffect(() => {
    if (!open || Platform.OS !== "web") return;
    // Near the end of the window, the page moves up to show the whole list.
    (list.current as unknown as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
  }, [open]);
  if (!slash) return null;
  const rows = Platform.OS === "web" ? 7 : 4;
  const found = findChoices(slash.query);
  const shown = found.slice(Math.max(0, Math.min(slash.at - rows + 2, found.length - rows)));
  return (
    <View
      ref={list}
      {...(keepsFocus as object)}
      style={
        Platform.OS === "web"
          ? ({ paddingVertical: 6, maxWidth: 320, scrollMarginBottom: 84 } as object)
          : { paddingHorizontal: 12, paddingBottom: 8 }
      }
    >
      <DropdownSurface style={{ padding: 6 }}>
        {shown.slice(0, rows).map((choice) => (
          <Pressable
            key={choice.id}
            accessibilityRole="button"
            accessibilityLabel={choice.label}
            onPress={() => editor.add(choice)}
          >
            {(state) => (
              <DropdownRowFace
                item={{ ...choice, onPress: () => {} }}
                pictured
                lit={
                  state.pressed ||
                  !!(state as { hovered?: boolean }).hovered ||
                  found[slash.at] === choice
                }
              />
            )}
          </Pressable>
        ))}
      </DropdownSurface>
    </View>
  );
}
