// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { TextRow } from "./account-editor";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const flat = (style: unknown): object =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : ((style || {}) as object);
  return {
    ...native,
    Text: ({ children, style }: PropsWithChildren<{ style?: unknown }>) => (
      <span data-style={JSON.stringify(flat(style))}>{children}</span>
    ),
    TextInput: ({ accessibilityLabel, style }: { accessibilityLabel: string; style: unknown }) => (
      <input aria-label={accessibilityLabel} data-style={JSON.stringify(flat(style))} />
    ),
  };
});
vi.mock("expo-router", () => ({
  router: {},
  Stack: { Screen: () => null },
  useLocalSearchParams: () => ({}),
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "id" }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
vi.mock("../../components/action-toast", () => ({ actionToast: vi.fn(), dismissToast: vi.fn() }));
vi.mock("../../components/forms/form-save", () => ({
  FormSave: () => null,
  FormSaveSpace: () => null,
  useFormKeyboardOffset: () => 0,
}));
vi.mock("../appearance/data", () => ({ useRecordLook: () => null }));
vi.mock("../appearance/look-editor", () => ({ LookRow: () => null }));
vi.mock("./data", () => ({ useFinance: vi.fn(), useFinanceRead: vi.fn() }));
vi.mock("./manual-creation", () => ({ ManualCreationGate: () => null }));
vi.mock("./creation-intent", () => ({ useFinanceCreation: vi.fn() }));
vi.mock("./ui", () => ({}));
vi.mock("../../components/forms/form-rows", () => ({ formRow: {}, PaddedSurfaceRows: () => null }));
vi.mock("../../components/forms/enum-choice", () => ({ EnumChoice: () => null }));
vi.mock("../../components/alert", () => ({ Alert: () => null }));
vi.mock("../../components/editor-header", () => ({ editorDismissOptions: {} }));

it("keeps a field's label as wide as its words", () => {
  render(<TextRow label="Institution" value="" onChangeText={() => {}} />);
  // `flex: 0` alone is a zero basis in the browser, so the size must come from the words.
  expect(JSON.parse(screen.getByText("Institution").dataset.style ?? "{}")).toMatchObject({
    flex: 0,
    flexShrink: 0,
    flexBasis: "auto",
  });
});

it("lets a field shrink to the room its label leaves", () => {
  render(<TextRow label="Baseline monthly debt payment" value="" onChangeText={() => {}} />);
  // A browser's field otherwise keeps a width of its own and runs off a phone's screen.
  const field = screen.getByLabelText("Baseline monthly debt payment");
  expect(JSON.parse(field.dataset.style ?? "{}")).toMatchObject({ flex: 1, minWidth: 0 });
});
