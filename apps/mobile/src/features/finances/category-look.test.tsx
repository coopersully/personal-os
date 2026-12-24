// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CategoryLookRow, useCategoryIcon } from "./category-look";
import { categoryIcon } from "./category-presentation";

const h = vi.hoisted(() => ({ looks: [] as unknown[], reads: [] as boolean[] }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../appearance/data", () => ({
  useAppearances: () => h.looks,
  useRecordLook: (kind: string, id: string) => ({ kind, id }),
}));
vi.mock("../appearance/look-editor", () => ({
  LookRow: ({ record, name }: { record: { kind: string; id: string }; name: string }) => (
    <p>{`${record.kind} ${record.id} ${name}`}</p>
  ),
}));
vi.mock("./data", () => ({
  useFinanceRead: (_key: string[], _read: unknown, enabled: boolean) => {
    h.reads.push(enabled);
    return { data: enabled ? [{ id: "pets", name: "Pet care" }] : undefined };
  },
}));
const Shown = ({ label }: { label: string }) => <p>{useCategoryIcon()(label)}</p>;
afterEach(() => {
  cleanup();
  h.looks = [];
  h.reads = [];
});

it("draws the chosen icon for a category and the standard one for the rest", () => {
  h.looks = [
    { kind: "finance_category", recordId: "pets", icon: "umbrella" },
    { kind: "habit", recordId: "pets", icon: "sun" },
  ];
  const { rerender } = render(<Shown label="Pet care" />);
  expect(screen.getByText("umbrella")).toBeInTheDocument();
  rerender(<Shown label="Groceries" />);
  expect(screen.getByText(categoryIcon("Groceries"))).toBeInTheDocument();
});

it("reads the categories only once one has a look", () => {
  h.looks = [{ kind: "finance_category", recordId: "pets", icon: null }];
  render(<Shown label="Pet care" />);
  expect(screen.getByText(categoryIcon("Pet care"))).toBeInTheDocument();
  expect(h.reads).toEqual([false]);
});

it("offers a look only for a category the person has", () => {
  const { container } = render(<CategoryLookRow name="Pet care" />);
  expect(screen.getByText("finance_category pets Pet care")).toBeInTheDocument();
  cleanup();
  render(<CategoryLookRow name="Uncategorized" />, { container });
  expect(screen.queryByText(/finance_category/)).toBeNull();
});
