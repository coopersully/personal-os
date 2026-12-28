// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LetterCard } from "./letter-card";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ scheme: "light" }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useColorScheme: () => h.scheme,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
afterEach(cleanup);

it("opens the reply, says who wrote and since when, and needs no name or subject", () => {
  const open = vi.fn();
  const letter = { about: "Since 8:12", onPress: open };
  render(
    <LetterCard
      {...letter}
      from={{ name: "Dana Reyes", address: "dana@example.test" }}
      subject="Re: Lease"
      hint="They asked for a date"
      wide
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: /^Reply to Dana Reyes, .*Lease, Since 8:12$/ }),
  );
  expect(open).toHaveBeenCalledOnce();
  cleanup();
  h.scheme = "dark";
  render(<LetterCard {...letter} from={{ name: null, address: "" }} subject="" />);
  expect(screen.getByRole("button", { name: /^Reply to / })).toBeVisible();
  expect(screen.getByText("Since 8:12")).toBeVisible();
});
