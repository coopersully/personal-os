// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ChatMessage, ChatRecord, hasChatContent } from "./chat-message";

function renderMessage(text: string, human: boolean, system = false) {
  return render(
    <MemoryRouter>
      <ChatMessage human={human} system={system} text={text} />
    </MemoryRouter>,
  );
}

describe("ChatMessage", () => {
  it("shows the decision a person replied to above their reply", () => {
    renderMessage("Decision: Approve rule [mail-rule:1]\n\nLooks right", true);
    expect(screen.getByText("Approve rule").closest(".chat-record")).toBeInTheDocument();
    expect(screen.getByText("Looks right")).toBeInTheDocument();
  });

  it("omits a blank decision reference", () => {
    const { container } = renderMessage("Decision:    [mail-rule:1]\n\nOkay", true);
    expect(container.querySelector(".chat-record")).not.toBeInTheDocument();
    expect(screen.getByText("Okay")).toBeInTheDocument();
  });

  it("links a person's mail conversation attachment to its thread", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    renderMessage(
      `Mail conversation: Lease renewal [mail-thread:${id}]\n\nCan you check this?`,
      true,
    );
    expect(screen.getByRole("link", { name: /Lease renewal/ })).toHaveAttribute(
      "href",
      `/mail?thread=${id}`,
    );
    expect(screen.getByText("Can you check this?")).toBeInTheDocument();
  });

  it("renders a system notice as plain text without a bubble for blank text", () => {
    const { container, unmount } = renderMessage("**Sync paused**", false, true);
    expect(screen.getByText("**Sync paused**")).toBeInTheDocument();
    unmount();
    const blank = renderMessage("   ", false);
    expect(blank.container).toBeEmptyDOMElement();
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ChatRecord", () => {
  it("shows a reply mark without a destination and links to one when given", () => {
    const { container } = render(
      <MemoryRouter>
        <ChatRecord>Plain record</ChatRecord>
        <ChatRecord to="/tasks?view=today">Today tasks</ChatRecord>
      </MemoryRouter>,
    );
    expect(container.querySelector("div.chat-record")).toHaveTextContent("Plain record");
    expect(screen.getByRole("link", { name: /Today tasks/ })).toHaveAttribute(
      "href",
      "/tasks?view=today",
    );
  });

  it("detects whether a message has visible content", () => {
    expect(hasChatContent({ text: " \n" })).toBe(false);
    expect(hasChatContent({ text: "hi" })).toBe(true);
  });
});
