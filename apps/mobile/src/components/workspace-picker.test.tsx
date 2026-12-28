// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { type PropsWithChildren, type Ref, useEffect, useImperativeHandle } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { DropdownGroup } from "./dropdown";
import { WorkspacePicker } from "./workspace-picker";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ fontScale: 1, lit: {} as Record<string, string> }));
type Props = PropsWithChildren<{ ref?: Ref<unknown>; onLayout?: () => void }>;
vi.mock("react-native", () => ({
  useWindowDimensions: () => ({ fontScale: h.fontScale }),
  View: ({ ref, onLayout, children }: Props) => {
    useImperativeHandle(ref, () => ({
      measureInWindow: (done: (...frame: number[]) => void) => done(24, 106, 292, 46),
    }));
    useEffect(() => onLayout?.(), [onLayout]);
    return <div>{children}</div>;
  },
}));
vi.mock("./dropdown", () => {
  const face =
    (kind: string) =>
    ({ item, lit }: { item: { id: string }; lit: boolean }) => {
      h.lit[item.id] = `${kind}${lit ? " lit" : ""}`;
      return null;
    };
  const pass = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    dropdownPad: 6,
    DropdownSurface: pass,
    DropdownButtons: pass,
    DropdownLine: () => <hr />,
    DropdownRowFace: face("row"),
    DropdownButtonFace: face("button"),
    hasPictures: () => true,
    inButtons: (group: DropdownGroup, scale: number) => !!group.buttons && scale < 1.3,
  };
});
afterEach(cleanup);

const item = (id: string, here?: string) => ({ id, label: id, here, onPress: vi.fn() });
const groups: DropdownGroup[] = [
  { id: "workspaces", items: [item("mail", "#d4386f"), item("tasks")] },
  { id: "elsewhere", buttons: true, items: [item("memory"), item("settings", "#202024")] },
];

it("draws the menu's own rows and buttons, says where each is, and lights the one under a finger", () => {
  const onPlace = vi.fn();
  const view = render(<WorkspacePicker groups={groups} hovered={null} onPlace={onPlace} />);
  expect(h.lit).toEqual({ mail: "row", tasks: "row", memory: "button", settings: "button lit" });
  expect(document.querySelectorAll("hr")).toHaveLength(1);
  expect(onPlace).toHaveBeenCalledWith("tasks", { x: 24, y: 106, width: 292, height: 46 });
  view.rerender(<WorkspacePicker groups={groups} hovered="tasks" onPlace={onPlace} />);
  expect(h.lit).toMatchObject({ tasks: "row lit", settings: "button" });
  view.rerender(<WorkspacePicker groups={groups} hovered="memory" onPlace={onPlace} />);
  expect(h.lit).toMatchObject({ tasks: "row", memory: "button lit" });
  h.fontScale = 2;
  view.rerender(<WorkspacePicker groups={groups} hovered={null} onPlace={onPlace} />);
  expect(h.lit).toMatchObject({ memory: "row", settings: "row" });
});
