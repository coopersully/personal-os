// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { recordTaskMotion } from "./task-motion";
import { TaskStack, TaskStackItem } from "./task-stack";

it.each(["complete", "trash", "restore"] as const)("only wipes rows removed by %s", (action) => {
  const client = new QueryClient();
  const renderStack = (shown: boolean) => (
    <QueryClientProvider client={client}>
      <TaskStack>
        {shown && (
          <TaskStackItem recordKey="task:1" key="row">
            Update the plan
          </TaskStackItem>
        )}
        <TaskStackItem key="other" recordKey="task:2">
          Keep this task
        </TaskStackItem>
      </TaskStack>
    </QueryClientProvider>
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
    recordTaskMotion(client, "task:1", action);
    view.rerender(renderStack(false));
    expect(row.getAttribute("data-glint")).toBe(action);
    expect(animate).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          clipPath: action === "restore" ? "inset(0 100% 0 0)" : "inset(0 0 0 100%)",
          height: "0px",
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

it.each(["filter", "reduced motion", "expired receipt"])(
  "removes rows immediately for %s",
  (reason) => {
    const client = new QueryClient();
    const stack = (shown: boolean) => (
      <QueryClientProvider client={client}>
        <TaskStack>
          {shown && (
            <TaskStackItem recordKey="task:1" key="row">
              Original
            </TaskStackItem>
          )}
        </TaskStack>
      </QueryClientProvider>
    );
    const view = render(stack(true));
    const row = view.getByText("Original");
    const animate = vi.fn();
    Object.assign(row, { animate });
    const media = vi
      .spyOn(window, "matchMedia")
      .mockReturnValue({ matches: reason === "reduced motion" } as MediaQueryList);
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    try {
      if (reason !== "filter") recordTaskMotion(client, "task:1", "complete");
      if (reason === "expired receipt") clock.mockReturnValue(6000);
      view.rerender(stack(false));
      expect(animate).not.toHaveBeenCalled();
      expect(view.queryByText("Original")).toBeNull();
    } finally {
      clock.mockRestore();
      media.mockRestore();
    }
  },
);

it("glints without removing a completed task in a view that retains it", () => {
  const client = new QueryClient();
  const stack = (completed: boolean) => (
    <QueryClientProvider client={client}>
      <TaskStack>
        <TaskStackItem recordKey="task:1" key="row" completed={completed}>
          Retained
        </TaskStackItem>
      </TaskStack>
    </QueryClientProvider>
  );
  const view = render(stack(false));
  const row = view.getByText("Retained");
  const animate = vi.fn();
  Object.assign(row, { animate });
  const media = vi
    .spyOn(window, "matchMedia")
    .mockReturnValue({ matches: false } as MediaQueryList);
  try {
    recordTaskMotion(client, "task:1", "complete");
    view.rerender(stack(true));
    expect(row.dataset.glint).toBe("complete");
    expect(row.hasAttribute("inert")).toBe(false);
    expect(animate).not.toHaveBeenCalled();
    view.rerender(stack(false));
    expect(row.dataset.glint).toBeUndefined();
  } finally {
    media.mockRestore();
  }
});
