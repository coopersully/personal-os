// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FilterChip } from "./filter-chip";
import { InGroup } from "./forms/in-group";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("./icons", () => ({ Icon: () => null }));
afterEach(cleanup);

it("keeps a visible shape on a group's surface", () => {
  const chip = (label: string) => (
    <FilterChip label={label} selected={false} color="#123456" onPress={() => {}} />
  );
  render(
    <>
      {chip("On a page")}
      <InGroup value>{chip("In a group")}</InGroup>
    </>,
  );
  const look = (name: string) => screen.getByRole("button", { name }).style.backgroundColor;
  expect(look("In a group")).not.toBe("");
  expect(look("In a group")).not.toBe(look("On a page"));
});
