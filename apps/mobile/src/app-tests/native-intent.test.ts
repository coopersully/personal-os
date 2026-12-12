import { afterEach, expect, it, vi } from "vitest";
import { redirectSystemPath } from "../app/+native-intent";
import { takeLink } from "../features/links/pending";

vi.mock("../features/auth/context", () => ({ mobileAppOrigin: "https://nohmi.example" }));
afterEach(() => {
  takeLink();
});

const id = "10000000-0000-4000-8000-000000000001";

it("queues a link on the configured web origin and leaves other paths to the router", () => {
  expect(
    redirectSystemPath({ path: `https://nohmi.example/tasks?task=${id}`, initial: true }),
  ).toBe("/");
  expect(takeLink()).toEqual({
    kind: "screen",
    href: { pathname: "/task-editor", params: { id, kind: "task" } },
  });
  expect(redirectSystemPath({ path: "personal-os://settings", initial: false })).toBe(
    "personal-os://settings",
  );
  expect(takeLink()).toBeNull();
});
