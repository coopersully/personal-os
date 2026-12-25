// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ShownPage } from "../../navigation/shown";
import { useReadFailure } from "./read-failure";

const h = vi.hoisted(() => ({ problem: vi.fn(), dismiss: vi.fn() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({ problem: () => h.problem(title) }),
  dismissToast: h.dismiss,
}));
afterEach(cleanup);

const refetch = async () => {};
function Questions() {
  useReadFailure(
    { isError: true, isSuccess: false, errorUpdatedAt: 1, refetch },
    "questions",
    "Couldn’t load these questions",
  );
  return null;
}
const page = (shown: boolean) => (
  <ShownPage shown={shown}>
    <Questions />
  </ShownPage>
);

it("says a read failed only once its page is open", () => {
  const { rerender } = render(page(false));
  expect(h.problem).not.toHaveBeenCalled();
  rerender(page(true));
  expect(h.problem).toHaveBeenCalledExactlyOnceWith("Couldn’t load these questions");
});
