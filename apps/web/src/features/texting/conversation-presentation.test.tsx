// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { TextingAgentStatus, TextMessage } from "@personal-os/domain";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ConversationPreview } from "./conversation-preview";
import { ConversationSetup } from "./conversation-setup";
import { ConversationView } from "./conversation-view";

function mount(element: React.ReactNode) {
  return render(<MemoryRouter>{element}</MemoryRouter>);
}

it("renders fictional global history with unframed system notices and compact adjacent replies", () => {
  mount(<ConversationPreview mode="messages" timeZone="UTC" />);
  expect(screen.getByText(/fictional messages/)).toBeVisible();
  const notice = screen.getByRole("listitem", { name: "System event" });
  expect(within(notice).queryByText("Your agent")).not.toBeInTheDocument();
  expect(within(notice).queryByText("Delivered")).not.toBeInTheDocument();
  expect(notice.querySelector(".rounded-2xl")).toBeNull();
  const adjacent = screen.getAllByRole("link", { name: "Reply to previous message" });
  expect(adjacent.length).toBeGreaterThan(0);
  for (const reply of adjacent) {
    expect(reply.textContent).toBe("");
    expect(reply.closest(".rounded-2xl")).toBeNull();
  }
  const earlier = screen.getByRole("link", { name: /Reply to: What’s on my calendar/ });
  expect(earlier).toHaveAttribute("href", "#message-demo-one");
  expect(earlier.closest(".rounded-2xl")).toBeNull();
});

it("keeps a mixed original in a filtered preview and routes back to its full context", async () => {
  const user = userEvent.setup();
  mount(<ConversationPreview mode="messages" workspace="tasks" timeZone="UTC" />);
  expect(screen.getByText(/What’s on my calendar this afternoon/)).toBeVisible();
  expect(screen.queryByText(/can you check my recent spending/i)).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Full conversation" })).toHaveAttribute(
    "href",
    "/messages?preview=messages#message-demo-one",
  );
  await user.click(screen.getByRole("button", { name: "Message views" }));
  expect(screen.getByRole("menuitem", { name: "All messages" })).toHaveAttribute(
    "href",
    "/messages?preview=messages",
  );
  expect(screen.getByRole("menuitem", { name: "Tasks" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("menuitem", { name: "Preview setup" })).toHaveAttribute(
    "href",
    "/messages?workspace=tasks&preview=messages-locked",
  );
  expect(screen.getByRole("menuitem", { name: "Exit preview" })).toHaveAttribute(
    "href",
    "/messages",
  );
});

it("offers all messages from an empty workspace without losing preview isolation", () => {
  mount(<ConversationPreview mode="messages" workspace="mail" timeZone="UTC" />);
  expect(screen.getByText("No Mail messages yet")).toBeVisible();
  expect(screen.getByRole("link", { name: "View all messages" })).toHaveAttribute(
    "href",
    "/messages?preview=messages",
  );
  expect(screen.queryByRole("list", { name: "Conversation history" })).not.toBeInTheDocument();
});

it("shows routine setup in the locked preview", () => {
  mount(<ConversationPreview mode="messages-locked" timeZone="UTC" />);
  expect(screen.getByText("Connect your agent to unlock Messages")).toBeVisible();
  expect(screen.getByText(/Choose a Claude routine/)).toBeVisible();
  expect(screen.queryByRole("list", { name: "Conversation history" })).not.toBeInTheDocument();
});

it("names missing agent permissions without implying that messages are unlocked", () => {
  const status: TextingAgentStatus = {
    enabled: true,
    scheduleId: null,
    readiness: "permission_required",
    chatReady: false,
    verifiedAt: null,
    pendingCount: 0,
    routines: [],
    runs: [],
    nextRunCursor: null,
    instructions: "",
  };
  mount(<ConversationSetup status={status} />);
  expect(screen.getByText(/A phone number is optional/)).toBeVisible();
  expect(
    screen.getByText(/Allow your connected agent to read, write and execute Texting/),
  ).toBeVisible();
  expect(screen.queryByRole("img", { name: "Complete" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open Texting settings" })).toHaveAttribute(
    "href",
    "/settings?page=texting",
  );
});

it("omits empty messages and their status without fabricating an absent reply parent", () => {
  const message: TextMessage = {
    id: "pending",
    text: "",
    senderKind: "agent",
    direction: "outbound",
    status: "queued",
    workspaces: [],
    replyToMessageIds: ["outside-window"],
    classifiedAt: null,
    occurredAt: "2026-11-05T14:00:00Z",
    localDateTime: "",
    occurredAtSource: "nohmi",
    contentKind: null,
    deliveredAt: null,
    sentAt: null,
    actualSegments: null,
    predictedSegments: null,
    seriesId: null,
    seriesPart: null,
    seriesTotal: null,
  };
  mount(
    <ConversationView
      messages={[
        message,
        {
          ...message,
          id: "linked",
          senderKind: "human",
          direction: "inbound",
          text: "Decision: Turn on newsletters? [mail:news:1]\n\nYes please",
        },
        {
          ...message,
          id: "tomorrow",
          text: "Following day",
          occurredAt: "2026-11-06T14:00:00Z",
          status: "delivered",
        },
      ]}
      timeZone="UTC"
    />,
  );
  const bubble = screen.getByText("Yes please").closest(".chat-bubble");
  expect(screen.getByText("Turn on newsletters?")).toBeVisible();
  expect(bubble).not.toHaveTextContent("Turn on newsletters?");
  expect(screen.queryByText("Message without text")).toBeNull();
  expect(screen.queryByText("queued")).toBeNull();
  expect(screen.getByText("Delivered")).toBeVisible();
  expect(screen.queryByRole("link", { name: /Reply to/ })).not.toBeInTheDocument();
  expect(screen.getByText("November 5, 2026")).toBeVisible();
  expect(screen.getByText("November 6, 2026")).toBeVisible();
});

it("links an empty live workspace to all messages and labels raw delivery states", () => {
  const view = mount(<ConversationView messages={[]} workspace="mail" timeZone="UTC" />);
  expect(screen.getByRole("link", { name: "View all messages" })).toHaveAttribute(
    "href",
    "/messages",
  );
  view.unmount();
  mount(
    <ConversationView
      workspace="tasks"
      timeZone="UTC"
      messages={[
        {
          id: "failed",
          direction: "outbound",
          senderKind: "agent",
          text: "Could not reach you",
          status: "failed",
          occurredAt: "2026-11-30T10:00:00Z",
          workspaces: ["tasks", "calendar"],
        } as TextMessage,
        {
          id: "plain",
          direction: "outbound",
          senderKind: "agent",
          text: "No workspace note",
          status: "unknown",
          occurredAt: "2026-11-30T10:05:00Z",
        } as TextMessage,
      ]}
    />,
  );
  expect(screen.getByText("failed")).toBeVisible();
  expect(screen.getByText("Delivery unconfirmed")).toBeVisible();
  const full = screen.getAllByRole("link", { name: "Full conversation" });
  expect(full).toHaveLength(1);
  expect(full[0]).toHaveAttribute("href", "/messages#message-failed");
});
