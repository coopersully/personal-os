import { useEffect, useRef, useState } from "react";
import { View, type ViewInstance } from "react-native";
import {
  type Anchor,
  type DropdownGroup,
  type DropdownItem,
  DropdownMenu,
} from "../../../components/dropdown";
import { Icon } from "../../../components/icons";
import { useTheme } from "../../../theme";
import { shapeChoices } from "../add-menu";
import { shapeOf } from "../editing";
import type { RichPage } from "./controller";

type Over = { id: string; top: number; left: number; height: number };
const width = 20;
/** Farther than this is a drag and not a click. */
const slack = 4;
/** This close to the window's edge, a drag moves the page. */
const edge = 70;

/**
 * The grip beside the line under the pointer. A click opens what the line can do, and dragging it
 * moves the line, or every selected one, with what it holds.
 */
export function LineHandle({ page }: { page: RichPage }) {
  const t = useTheme();
  const box = useRef<ViewInstance>(null);
  const grip = useRef<ViewInstance>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [drop, setDrop] = useState<{ top: number; left: number } | null>(null);
  const [menu, setMenu] = useState<Anchor | null>(null);
  const [turning, setTurning] = useState(false);
  const busy = useRef(false);
  busy.current = !!drop || !!menu;
  useEffect(() => {
    const root = (box.current as unknown as HTMLElement | null)?.parentElement;
    if (!root || !window.matchMedia?.("(hover: hover)").matches) return;
    const move = (event: MouseEvent) => {
      if (busy.current || event.buttons) return;
      setOver((now) => {
        const next = page.lineUnder(event.clientY, root);
        return next && now && next.id === now.id && next.top === now.top && next.left === now.left
          ? now
          : next;
      });
    };
    // Writing hides it too, so nothing moves beside the words.
    const leave = () => !busy.current && setOver(null);
    root.addEventListener("mousemove", move);
    root.addEventListener("mouseleave", leave);
    root.addEventListener("keydown", leave);
    return () => {
      root.removeEventListener("mousemove", move);
      root.removeEventListener("mouseleave", leave);
      root.removeEventListener("keydown", leave);
    };
  }, [page]);

  const press = (event: PointerEvent, id: string) => {
    if (event.button) return;
    event.preventDefault();
    const root = (box.current as unknown as HTMLElement).parentElement as HTMLElement;
    const start = { x: event.clientX, y: event.clientY };
    const picked = page.read().picked;
    const ids = picked?.has(id) ? picked : new Set([id]);
    let to: ReturnType<RichPage["gapAt"]> = null;
    let dragging = false;
    let y = event.clientY;
    let frame = 0;
    const look = () => {
      to = page.gapAt(y, root, ids);
      setDrop(to);
    };
    const roll = () => {
      const by = y < edge ? -12 : y > window.innerHeight - edge ? 12 : 0;
      if (by) {
        page.scrollBy(by);
        look();
      }
      frame = requestAnimationFrame(roll);
    };
    const move = (next: PointerEvent) => {
      y = next.clientY;
      if (!dragging) {
        if (Math.hypot(next.clientX - start.x, next.clientY - start.y) < slack) return;
        dragging = true;
        document.body.style.cursor = "grabbing";
        frame = requestAnimationFrame(roll);
      }
      look();
    };
    const end = (how: "drop" | "leave") => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onEscape, true);
      cancelAnimationFrame(frame);
      document.body.style.cursor = "";
      setDrop(null);
      if (how === "leave") return;
      if (!dragging) return open(id);
      setOver(null);
      if (to) page.place(ids, to.before);
    };
    const up = () => end("drop");
    const cancel = () => end("leave");
    const onEscape = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return;
      key.preventDefault();
      key.stopPropagation();
      cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onEscape, true);
  };
  const open = (id: string) => {
    const rect = (grip.current as unknown as HTMLElement | null)?.getBoundingClientRect();
    if (!rect) return;
    page.hold();
    if (!page.read().picked?.has(id)) page.pick(id);
    setTurning(false);
    setMenu({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  };
  const block = over && page.session.read().blocks.find(({ id }) => id === over.id);
  // What a line holds comes along when it moves, but it is still one line that was chosen.
  const many = !!page.read().picked && page.chosen().length > 1;
  const ids = () => page.read().picked ?? new Set(over ? [over.id] : []);
  const shape = block ? shapeOf(block) : null;
  const groups = (): DropdownGroup[] => {
    if (!block) return [];
    if (turning)
      return [
        {
          id: "turn",
          title: "Turn into",
          items: shapeChoices.flatMap((choice): DropdownItem[] =>
            "shape" in choice
              ? [
                  {
                    id: choice.id,
                    label: choice.label,
                    icon: choice.icon,
                    iconScale: choice.iconScale,
                    choice: "radio",
                    selected: !many && shape === choice.shape,
                    onPress: () => page.turn(page.chosen(), choice.shape),
                  },
                ]
              : [],
          ),
        },
      ];
    // With several lines selected, only what works on all of them is offered.
    const actions = page
      .menu(block)
      .filter(({ id }) => id !== "select" && !(many && (id === "task" || id === "link")));
    const run: Partial<Record<string, () => void>> = {
      copy: () => page.picking.copy(ids()),
      up: () => page.picking.move(ids(), -1),
      down: () => page.picking.move(ids(), 1),
      delete: () => page.remove(ids()),
    };
    const row = ({ id, label, icon, destructive, onPress }: (typeof actions)[number]) => ({
      id,
      label,
      icon,
      destructive,
      onPress: run[id] ?? onPress,
    });
    return [
      {
        id: "line",
        items: [
          ...(shape || many
            ? [
                {
                  id: "turn",
                  label: "Turn into",
                  icon: "paragraph" as const,
                  stays: true,
                  onPress: () => setTurning(true),
                },
              ]
            : []),
          {
            id: "duplicate",
            label: "Duplicate",
            icon: "copy" as const,
            onPress: () => page.duplicate(ids()),
          },
          ...actions.filter(({ destructive }) => !destructive).map(row),
        ],
      },
      { id: "delete", items: actions.filter(({ destructive }) => destructive).map(row) },
    ];
  };
  return (
    <>
      <View ref={box} />
      {over && !drop && (
        <View
          ref={grip}
          role="button"
          aria-label="Move or change this line"
          aria-haspopup="menu"
          {...({
            onPointerDown: (event: { nativeEvent: PointerEvent }) =>
              press(event.nativeEvent, over.id),
            // A screen reader or voice control clicks without a pointer.
            onClick: (event: { nativeEvent: MouseEvent }) =>
              event.nativeEvent.detail === 0 && open(over.id),
            onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
          } as object)}
          style={
            {
              position: "absolute",
              left: over.left - width,
              top: over.top,
              width,
              height: over.height,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 6,
              cursor: "grab",
              userSelect: "none",
              backgroundColor: menu ? t.pressed : "transparent",
            } as object
          }
        >
          <Icon name="reorder" size={16} color={t.secondary} />
        </View>
      )}
      {drop && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: drop.left,
            right: 0,
            top: drop.top - 1,
            height: 3,
            borderRadius: 2,
            backgroundColor: t.notes,
          }}
        />
      )}
      <DropdownMenu
        anchor={menu}
        label={turning ? "Turn into" : "This line"}
        groups={menu ? groups() : []}
        onClose={() => setMenu(null)}
        onClosed={page.release}
      />
    </>
  );
}
