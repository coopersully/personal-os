// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { TaskStack, TaskStackItem } from "./task-stack";

it.each(["complete", "trash", "restore"] as const)("only wipes rows removed by %s", (action) => {
  const renderStack = (shown: boolean) => (
    <TaskStack>
      {shown && (
        <TaskStackItem action={action} key="row">
          Update the plan
        </TaskStackItem>
      )}
      <TaskStackItem key="other">Keep this task</TaskStackItem>
    </TaskStack>
  );
  const view = render(renderStack(true));
  const row = view.getByText("Update the plan");
  const animation = { onfinish: undefined as (() => void) | undefined, cancel: vi.fn() };
  const animate = vi.fn(() => animation);
  Object.assign(row, { animate });
  const media = vi
    .spyOn(window, "matchMedia")
    .mockReturnValue({ matches: false } as MediaQueryList);
  try {
    view.rerender(renderStack(true));
    expect(animate).not.toHaveBeenCalled();
    view.rerender(renderStack(false));
    expect(animate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          clipPath: action === "restore" ? "inset(0 100% 0 0)" : "inset(0 0 0 100%)",
          background: action === "trash" ? "var(--destructive)" : "var(--selection)",
        }),
      ]),
      expect.anything(),
    );
    expect(row.hasAttribute("inert")).toBe(true);
    act(() => animation.onfinish?.());
    expect(view.queryByText("Update the plan")).toBeNull();
    expect(view.getByText("Keep this task")).toBeTruthy();
  } finally {
    media.mockRestore();
  }
});
