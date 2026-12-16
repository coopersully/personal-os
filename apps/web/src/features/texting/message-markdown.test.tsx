// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { MessageMarkdown } from "./message-markdown";

it("keeps table column labels with their values in the compact message layout", () => {
  const { container, rerender } = render(
    <MessageMarkdown
      text={
        "| Task | Day | Cost | Owner | State |\n|---|---|---|---|---|\n| Book | Tue | $5 | Me | Done |"
      }
    />,
  );
  expect(within(screen.getByRole("table")).getByRole("cell", { name: "Book" })).toBeVisible();
  expect(container.querySelector(".chat-table")).toHaveAttribute("data-wide", "true");
  const row = container.querySelector("dl")!;
  expect(
    Array.from(row.children, (pair) => [
      pair.querySelector("dt")?.textContent,
      pair.querySelector("dd")?.textContent,
    ]),
  ).toEqual([
    ["Task", "Book"],
    ["Day", "Tue"],
    ["Cost", "$5"],
    ["Owner", "Me"],
    ["State", "Done"],
  ]);
  rerender(<MessageMarkdown text={"| Task | Day |\n|---|---|"} />);
  expect(screen.getByText("Task · Day")).toBeVisible();
  expect(screen.queryByRole("table")).toBeNull();
});

it("opens source links separately and presents image descriptions without loading remote images", () => {
  const { container } = render(
    <MessageMarkdown
      text={
        "[Statement](https://example.com/report) ![Bank logo](https://example.com/logo.png) **Summary** <script>alert(1)</script>"
      }
    />,
  );
  const link = screen.getByRole("link", { name: "Statement" });
  expect(link).toHaveAttribute("href", "https://example.com/report");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByText("Bank logo")).toBeVisible();
  expect(container.querySelector("strong")).toHaveTextContent("Summary");
  expect(container.querySelector("img,script")).toBeNull();
});

it("keeps a narrow table unmarked as wide", () => {
  const { container } = render(
    <MessageMarkdown text={"| Task | Day |\n|---|---|\n| Book | Tue |"} />,
  );
  expect(container.querySelector(".chat-table")).not.toHaveAttribute("data-wide");
  expect(within(screen.getByRole("table")).getByRole("cell", { name: "Tue" })).toBeVisible();
});
