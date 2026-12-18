// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PremiereCalendar, PremiereMail } from "./premiere-records.js";
import { PremiereTasks } from "./premiere-tasks.js";

describe("premiere previews", () => {
  it("drafts, saves, and reopens a mail reply only when it has text", async () => {
    const user = userEvent.setup();
    render(<PremiereMail />);
    await user.click(screen.getByRole("button", { name: "Maya: Cinema booking" }));
    await user.click(screen.getByRole("button", { name: "Draft reply" }));
    const save = screen.getByRole("button", { name: "Save draft" });
    expect(save).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "Reply draft" }), "   ");
    save.closest("form")?.requestSubmit();
    expect(screen.getByRole("textbox", { name: "Reply draft" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Reply draft" }), "See you there ");
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(screen.getByText("See you there")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit draft" }));
    expect(screen.getByRole("textbox", { name: "Reply draft" })).toHaveValue("   See you there ");
  });

  it("switches the calendar preview between days", async () => {
    const user = userEvent.setup();
    render(<PremiereCalendar />);
    expect(screen.getByText("Final edit")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fri 23" }));
    expect(screen.getByText("Opening night")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fri 23" })).toHaveAttribute("aria-pressed", "true");
  });

  it("scales the task preview to the device bezel and follows resizes", () => {
    const observed: (() => void)[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observed.push(callback);
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(750);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1000);
    try {
      const { unmount } = render(
        <div>
          <PremiereTasks />
        </div>,
      );
      const frame = screen.getByTitle("Premiere night task workspace");
      expect(frame.style.transform).toBe("scale(2)");
      expect(frame.style.height).toBe("500px");
      width.mockReturnValue(0);
      frame.style.transform = "";
      observed[0]?.();
      expect(frame.style.transform).toBe("");
      unmount();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it("sizes the task preview once when ResizeObserver is unavailable", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(375);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
    try {
      render(
        <div>
          <PremiereTasks />
        </div>,
      );
      expect(screen.getByTitle("Premiere night task workspace").style.height).toBe("800px");
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
