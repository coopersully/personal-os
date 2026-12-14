// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CopyButton } from "./copy-button";

const h = vi.hoisted(() => ({ copy: vi.fn(), feedback: vi.fn() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({ Platform: { OS: "ios" }, Clipboard: { setString: h.copy } }));
vi.mock("../features/settings/data", () => ({
  useSettingsAction: () => ({
    pending: false,
    run: async (run: () => Promise<void>, message: string) => {
      await run();
      h.feedback(message);
      return { ok: true };
    },
  }),
}));
vi.mock("../features/settings/settings-row", () => ({
  SettingsActionRow: ({
    label,
    disabled,
    onPress,
    icon,
  }: {
    label: string;
    disabled: boolean;
    onPress: () => void;
    icon: string;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress} data-icon={icon}>
      {label}
    </button>
  ),
}));
afterEach(cleanup);
it("copies the hidden value and confirms success on the same button", async () => {
  const view = render(<CopyButton label="Copy instructions" description="Instructions copied." />);
  const button = screen.getByRole("button", { name: "Copy instructions" });
  expect(button).toBeDisabled();
  view.rerender(
    <CopyButton
      label="Copy instructions"
      description="Instructions copied."
      value="hidden routine text"
    />,
  );
  expect(screen.queryByText("hidden routine text")).toBeNull();
  fireEvent.click(button);
  await waitFor(() => expect(button).toHaveAttribute("data-icon", "check"));
  expect(h.copy).toHaveBeenCalledWith("hidden routine text");
  expect(h.feedback).toHaveBeenCalledWith("Instructions copied.");
  expect(screen.queryByText("Instructions copied.")).toBeNull();
});
