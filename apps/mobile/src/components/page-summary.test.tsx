// @vitest-environment jsdom
/** A page's summary: when it opens by itself, how it goes away and how it comes back. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShownPage } from "../navigation/shown";
import { summaryHeader, usePageSummary } from "./page-summary";
import { BehindSummary, SummaryOverlay } from "./summary-overlay";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  saved: new Map<string, string>(),
  fail: false,
  slow: undefined as undefined | Promise<void>,
}));
vi.mock("./device-storage", () => ({
  getItemAsync: async (key: string) => {
    // A slow read answers with what was saved when it started.
    const saved = h.saved.get(key) ?? null;
    await h.slow;
    if (h.fail) throw new Error("locked");
    return saved;
  },
  setItemAsync: async (key: string, value: string) => {
    if (h.fail) throw new Error("locked");
    h.saved.set(key, value);
  },
}));
vi.mock("expo-router", () => ({ router: {}, useFocusEffect: () => {} }));
vi.mock("react-native", () => import("../../test/native"));
vi.mock("react-native-svg", () => import("../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("./summary-backdrop", () => ({ SummaryBackdrop: () => null }));

type Props = { owner?: string; id?: string; ready?: boolean; atTop?: () => boolean };
const reply = vi.fn();
function Page({ owner = "a", id, ready, atTop }: Props) {
  const summary = usePageSummary({
    page: "mail",
    owner,
    id,
    ...(ready !== undefined && { ready }),
    ...(atTop && { atTop }),
  });
  const { menu, close } = summaryHeader(summary, {
    menu: [{ id: "select", label: "Select", icon: "check", onPress: () => {} }],
  });
  return (
    <>
      {close ? (
        <button type="button" onClick={close.onPress}>
          {close.label}
        </button>
      ) : (
        menu?.map(({ id: row, label, onPress }) => (
          <button key={row} type="button" onClick={onPress}>
            {label}
          </button>
        ))
      )}
      <BehindSummary covered={summary.open}>
        <p>Rows</p>
      </BehindSummary>
      {summary.open && (
        <SummaryOverlay
          workspace="mail"
          top={300}
          title="One person needs you"
          line="Everyone else can wait."
          action={{ label: "Reply to Dana", onPress: reply }}
          dismiss={summary.dismiss}
        />
      )}
    </>
  );
}
const show = async (props: Props) => {
  const view = render(<Page {...props} />);
  await act(async () => {});
  return {
    again: async (next: Props) => {
      view.rerender(<Page {...next} />);
      await act(async () => {});
    },
  };
};
const words = () => screen.queryByText("One person needs you");

beforeEach(() => {
  h.saved.clear();
  h.fail = false;
  h.slow = undefined;
  reply.mockClear();
});
afterEach(cleanup);

it("opens a new summary once, and the X turns back into the menu that brings it back", async () => {
  const page = await show({ id: "1" });
  expect(words()).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reply to Dana" }));
  expect(reply).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole("button", { name: "Dismiss summary" }));
  expect(words()).toBeNull();
  expect(screen.getAllByRole("button").map((row) => row.textContent)).toEqual([
    "Show summary",
    "Select",
  ]);
  await page.again({ id: "1" });
  expect(words()).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Show summary" }));
  expect(words()).toBeTruthy();
  // The blurred page under the words.
  const outside = within(screen.getByTestId("page-summary")).getAllByRole("button").at(-1);
  fireEvent.click(outside as HTMLElement);
  expect(words()).toBeNull();

  await page.again({ id: "2" });
  expect(words()).toBeTruthy();
});

it("remembers what was dismissed after a relaunch, for that account only", async () => {
  await show({ id: "1" });
  fireEvent.click(screen.getByRole("button", { name: "Dismiss summary" }));
  await act(async () => {});
  cleanup();
  const page = await show({ id: "1" });
  expect(words()).toBeNull();
  await page.again({ owner: "b", id: "1" });
  expect(words()).toBeTruthy();
});

it("waits for the page, and never covers a list being read", async () => {
  const page = await show({ id: "1", ready: false });
  expect(words()).toBeNull();
  await page.again({ id: "1", ready: true, atTop: () => false });
  expect(words()).toBeNull();
  // Coming back up opens nothing by itself.
  await page.again({ id: "1", ready: true, atTop: () => true });
  expect(words()).toBeNull();
  await page.again({ id: "2", ready: true, atTop: () => true });
  expect(words()).toBeTruthy();
});

it("stays closed on a page nobody is looking at", async () => {
  render(
    <ShownPage shown={false}>
      <Page id="1" />
    </ShownPage>,
  );
  await act(async () => {});
  expect(words()).toBeNull();
});

it("still works when the device can't save", async () => {
  h.fail = true;
  await show({ id: "1" });
  expect(words()).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss summary" }));
  await act(async () => {});
  expect(words()).toBeNull();
});

it("keeps a summary dismissed before the device has answered", async () => {
  let answer = () => {};
  h.slow = new Promise((done) => {
    answer = done;
  });
  h.saved.set("personal-os.mail.summary-dismissed.v1.a", "0");
  await show({ id: "1" });
  fireEvent.click(screen.getByRole("button", { name: "Show summary" }));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss summary" }));
  await act(async () => answer());
  expect(words()).toBeNull();
});
