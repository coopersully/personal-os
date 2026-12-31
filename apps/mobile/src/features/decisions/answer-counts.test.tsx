// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ItemReview, MailQuestionsReview } from "./item-review";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
const h = vi.hoisted(() => ({
  listAgentAccessWorkItems: vi.fn(),
  listAttentionItems: vi.fn(),
  updateAttentionItem: vi.fn(),
  getMailQuestion: vi.fn(),
  answerMailQuestion: vi.fn(),
  listMailQuestions: vi.fn(),
  toast: {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("expo-router", () => ({
  router: { replace: vi.fn(), push: vi.fn(), canGoBack: () => false },
}));
vi.mock("../finances/data", () => ({
  useFinance: () => ({ api: h, owner: "demo", currentSession: () => true }),
}));
vi.mock("../links/pending", () => ({ offerLink: vi.fn() }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({ session: { api: () => h }, state: { user: { id: "demo" } } }),
}));
vi.mock("sonner-native", () => ({ toast: Object.assign(vi.fn(), h.toast) }));

const id = "10000000-0000-4000-8000-000000000001";
const page = (items: unknown[]) => ({ items, nextCursor: null, unavailableDomains: [] });
const glance = vi.fn(async () => ({}));
/** The workspace switcher's lines and Today read this one count. */
function Glance() {
  useQuery({ queryKey: ["today", "demo", "glance"], queryFn: glance, staleTime: Infinity });
  return null;
}
const show = (children: ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Glance />
      {children}
    </QueryClientProvider>,
  );
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("recounts what needs the person when an item is marked resolved", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(
    page([
      {
        id: `attention:${id}`,
        domain: "tasks",
        kind: "attention",
        priority: "normal",
        title: "Pay the plumber",
        summary: "The invoice is due Friday.",
        action: { label: "Open Tasks", to: "/tasks" },
      },
    ]),
  );
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  h.updateAttentionItem.mockResolvedValue({ id, version: 3 });
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  const resolve = await screen.findByRole("button", { name: "Mark done: Pay the plumber" });
  await waitFor(() => expect(resolve).toBeEnabled());
  expect(glance).toHaveBeenCalledOnce();
  fireEvent.click(resolve);
  await waitFor(() => expect(glance).toHaveBeenCalledTimes(2));
});

it("recounts what needs the person when a Mail question is answered", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(
    page([
      {
        id: `mail-question:${id}`,
        domain: "mail",
        kind: "review",
        priority: "person_review",
        title: "Answer a question about Mail",
        summary: "Is this a receipt?",
        action: { label: "Answer in Mail", to: `/mail/review?question=${id}` },
      },
    ]),
  );
  h.listMailQuestions.mockResolvedValue({
    items: [
      {
        id,
        status: "open",
        version: 3,
        reason: "Is this a receipt?",
        threadId: id,
        options: [
          { label: "No", value: "no" },
          { label: "Yes", value: "yes" },
        ],
      },
    ],
    nextCursor: null,
    total: 1,
  });
  h.answerMailQuestion.mockResolvedValue({});
  show(<MailQuestionsReview />);
  const yes = await screen.findByRole("button", { name: "Yes: Is this a receipt?" });
  await waitFor(() => expect(yes).toBeEnabled());
  expect(glance).toHaveBeenCalledOnce();
  fireEvent.click(yes);
  await waitFor(() => expect(glance).toHaveBeenCalledTimes(2));
});

it("recounts what needs the person when a conversation is filed from its card", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(
    page([
      {
        id: "mail-questions:open",
        domain: "mail",
        kind: "review",
        priority: "person_review",
        title: "File one conversation",
        summary: "One conversation waits.",
        action: { label: "Review", to: "/mail/review" },
      },
    ]),
  );
  h.listMailQuestions.mockResolvedValue({
    items: [
      {
        id,
        kind: "needs_disposition",
        status: "open",
        version: 1,
        threadId: id,
        reason: "nohmi doesn't know what you want done with it.",
        options: [{ label: "Keep for reference", value: "reference" }],
        conversation: {
          from: "Sender",
          receivedAt: "2025-04-02T12:00:00.000Z",
          subject: "Receipt",
        },
        suggestion: { answer: "reference", reason: "It came from an automated address." },
      },
    ],
    nextCursor: null,
    total: 1,
  });
  h.answerMailQuestion.mockResolvedValue({});
  show(<MailQuestionsReview />);
  const file = await screen.findByRole("button", {
    name: "Keep for reference: Keep for reference?",
  });
  expect(glance).toHaveBeenCalledOnce();
  fireEvent.click(file);
  await waitFor(() => expect(glance).toHaveBeenCalledTimes(2));
});
