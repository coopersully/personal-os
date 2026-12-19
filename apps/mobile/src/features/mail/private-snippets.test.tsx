// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { Platform } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MailComposer } from "./composer";
import { messageMeta } from "./data";
import { newStart } from "./draft-logic";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

const h = vi.hoisted(() => ({
  owner: "owner",
  confirm: vi.fn(),
  epoch: 1,
  accounts: vi.fn(),
  save: vi.fn(),
  send: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn(), loading: vi.fn() },
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    TextInput: (
      props: Parameters<typeof native.TextInput>[0] & {
        onSelectionChange?: (event: {
          nativeEvent: { selection: { start: number; end: number } };
        }) => void;
      },
    ) =>
      props.accessibilityLabel === "Message" ? (
        <input
          aria-label="Message"
          value={props.value}
          onChange={(e) => props.onChangeText?.(e.currentTarget.value)}
          onSelect={(e) =>
            props.onSelectionChange?.({
              nativeEvent: {
                selection: {
                  start: e.currentTarget.selectionStart ?? 0,
                  end: e.currentTarget.selectionEnd ?? 0,
                },
              },
            })
          }
        />
      ) : (
        <native.TextInput {...props} />
      ),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-router", () => ({ useFocusEffect: () => {} }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm }));
vi.mock("./drafts", () => ({
  sendUnconfirmed: () => false,
  useDraftWrites: () => ({ pending: false, save: h.save, send: h.send }),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: h.owner } },
    session: { epoch: () => h.epoch, api: () => ({ getMailSetupContext: h.accounts }) },
  }),
}));
let client: QueryClient;
const platform = Platform.OS;
beforeEach(() => {
  vi.clearAllMocks();
  h.owner = "owner";
  h.epoch = 1;
  h.accounts.mockResolvedValue({
    accounts: ["home", "work"].map((id) => ({
      accountId: id,
      label: id,
      email: `${id}@example.test`,
      mailboxes: [],
    })),
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  Platform.OS = platform;
  cleanup();
  client.clear();
});
const input = (label: string) => screen.getByRole("textbox", { name: label }) as HTMLInputElement;
const type = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const node = () => (
  <QueryClientProvider client={client}>
    <MailComposer start={newStart("home")} close={vi.fn()} />
  </QueryClientProvider>
);
const open = async () => {
  const view = render(node());
  await screen.findByRole("button", { name: "Snippets" });
  type("To", "Maya Chen <maya@example.test>");
  type("Subject", "Thursday");
  return view;
};
async function create(text = "Hello {{name}}") {
  press("Snippets");
  expect(screen.getByText(/30 minutes away/)).toBeTruthy();
  press("New snippet");
  type("Snippet name", "Greeting");
  type("Snippet text", text);
  press("Save snippet");
  await screen.findByRole("textbox", { name: "Snippet preview" });
}
function switchToWork() {
  press("From, home@example.test");
  fireEvent.click(screen.getByRole("radio", { name: "work@example.test" }));
}
it.each(["ios", "web"] as const)(
  "previews privately, edits unknowns and switches accounts without sending on %s",
  async (os) => {
    Platform.OS = os;
    await open();
    type("Message", "Draft. ");
    await create("Hi {{name}}, {{subject}} for {{email}} at {{time}}.");
    expect(input("Snippet preview").value).toBe(
      "Hi Maya Chen, Thursday for maya@example.test at {{time}}.",
    );
    expect(screen.getByText("From home@example.test")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Insert snippet" })).toBeDisabled();
    type("Snippet preview", "Hi Maya Chen, Thursday at ten.");
    press("Insert snippet");
    expect(input("Message").value).toBe("Draft. Hi Maya Chen, Thursday at ten.");
    expect(input("To").value).toBe("Maya Chen <maya@example.test>");
    expect(input("Subject").value).toBe("Thursday");
    const entry = client
      .getQueryCache()
      .find({ queryKey: ["mail", "owner", "private-snippets", 1, "home"] });
    expect(entry?.meta).toEqual(messageMeta);
    expect(JSON.stringify(entry?.queryKey)).not.toMatch(/Greeting|Maya|Hi/);
    switchToWork();
    expect(input("Message").value).toBe("Draft. Hi Maya Chen, Thursday at ten.");
    press("Snippets");
    expect(screen.queryByRole("button", { name: "Preview Greeting" })).toBeNull();
    expect(h.save).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
    expect(h.toast.success).toHaveBeenCalledWith(
      "Snippet inserted",
      expect.objectContaining({ duration: 10000 }),
    );
    expect(screen.queryByText("Snippet inserted")).toBeNull();
  },
);
it("requires a fresh preview when the recipient or selected text changes", async () => {
  await open();
  type("Message", "Hello world");
  await create();
  type("To", "Someone Else <someone@example.test>");
  expect(screen.queryByText("Insert snippet")).toBeNull();
  press("Preview Greeting");
  expect(input("Snippet preview").value).toBe("Hello Someone Else");
  const message = input("Message");
  message.focus();
  message.setSelectionRange(0, 5);
  fireEvent.select(message);
  expect(screen.queryByRole("textbox", { name: "Snippet preview" })).toBeNull();
  press("Preview Greeting");
  press("Replace selection");
  expect(input("Message").value).toBe("Hello Someone Else world");
  const undo = h.toast.success.mock.calls.at(-1)?.[1].action.onClick;
  act(() => undo());
  expect(input("Message").value).toBe("Hello world");
});
it("isolates names across session, owner, account and cache clear, including uncommitted creation", async () => {
  const view = await open();
  await create();
  view.unmount();
  const again = await open();
  press("Snippets");
  press("Preview Greeting");
  expect(input("Snippet preview").value).toBe("Hello Maya Chen");
  h.epoch++;
  press("Insert snippet");
  expect(input("Message").value).toBe("");
  again.unmount();
  const fresh = await open();
  press("Snippets");
  expect(screen.queryByText("Greeting")).toBeNull();
  press("New snippet");
  type("Snippet text", "Private text");
  switchToWork();
  expect(screen.queryByDisplayValue("Private text")).toBeNull();
  h.owner = "other";
  fresh.rerender(node());
  expect(screen.queryByRole("textbox", { name: "Snippet text" })).toBeNull();
  fresh.unmount();
  h.epoch = 1;
  const other = await open();
  press("Snippets");
  expect(screen.queryByText("Greeting")).toBeNull();
  other.unmount();
  h.owner = "owner";
  client.clear();
  await open();
  press("Snippets");
  expect(screen.queryByText("Greeting")).toBeNull();
  expect(h.send).not.toHaveBeenCalled();
});
it("keeps multi-recipient placeholders unresolved and prevents review of typed placeholders", async () => {
  await open();
  type("To", "a@example.test, b@example.test");
  await create("{{name}} {{email}}");
  expect(input("Snippet preview").value).toBe("{{name}} {{email}}");
  press("Close snippets");
  type("Message", "Hello {{name}}");
  press("Review and send");
  expect(h.confirm).toHaveBeenCalledWith(
    "Keep the double braces?",
    expect.any(String),
    expect.any(Function),
  );
  expect(screen.queryByText("Fill in the snippet fields.")).toBeNull();
  expect(h.save).not.toHaveBeenCalled();
  expect(h.send).not.toHaveBeenCalled();
});
it("rejects overly large expansions and never materializes a preview", async () => {
  await open();
  type("Subject", "x".repeat(900));
  press("Snippets");
  press("New snippet");
  type("Snippet name", "Long");
  type("Snippet text", "{{subject}}".repeat(200));
  press("Save snippet");
  expect(h.toast.error).toHaveBeenCalledWith("The preview is too long.");
  expect(screen.queryByRole("textbox", { name: "Snippet preview" })).toBeNull();
});

it("allows nested JSON and quoted addresses through ordinary review", async () => {
  await open();
  type("Message", 'Example from me@example.test {"a":{"b":3}}');
  press("Review and send");
  expect(h.confirm).not.toHaveBeenCalled();
  expect(h.save).toHaveBeenCalledOnce();
  expect(h.send).not.toHaveBeenCalled();
});
it("refuses stale Undo after a later body edit and ignores it after an account change", async () => {
  await open();
  await create();
  press("Insert snippet");
  const undo = h.toast.success.mock.calls.at(-1)?.[1].action.onClick;
  type("Message", "Later edit");
  act(() => undo());
  expect(input("Message").value).toBe("Later edit");
  expect(h.toast.error).toHaveBeenCalledWith("The draft has changed.");
  switchToWork();
  act(() => undo());
  expect(h.toast.error).toHaveBeenCalledOnce();
  expect(input("Message").value).toBe("Later edit");
});
it("prevents a delayed literal-field confirmation after changing the draft", async () => {
  await open();
  type("Message", "Hello {{person}}");
  press("Review and send");
  const continueReview = h.confirm.mock.calls.at(-1)?.[2];
  type("Message", "New text");
  act(() => continueReview());
  expect(h.save).not.toHaveBeenCalled();
  expect(h.send).not.toHaveBeenCalled();
});
