// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { Platform } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lastAnnouncement } from "../../components/feedback-store";
import { ItemReview, MailQuestionsReview, readWorkItems, reviewExit } from "./item-review";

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
  live: true,
  listAgentAccessWorkItems: vi.fn(),
  listAttentionItems: vi.fn(),
  updateAttentionItem: vi.fn(),
  getMailQuestion: vi.fn(),
  answerMailQuestion: vi.fn(),
  answerMailQuestions: vi.fn(),
  listMailQuestions: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  offerLink: vi.fn(),
  toast: {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("expo-router", () => ({
  router: { replace: h.replace, push: h.push, canGoBack: () => false },
}));
vi.mock("../finances/data", () => ({
  useFinance: () => ({ api: h, owner: "demo", currentSession: () => h.live }),
}));
vi.mock("../links/pending", () => ({ offerLink: h.offerLink }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({ session: { api: () => h }, state: { user: { id: "demo" } } }),
}));
vi.mock("sonner-native", () => ({ toast: Object.assign(vi.fn(), h.toast) }));

const id = "10000000-0000-4000-8000-000000000001";
const thread = "20000000-0000-4000-8000-000000000002";
const page = (items: unknown[], extra: Record<string, unknown> = {}) => ({
  items,
  nextCursor: null,
  unavailableDomains: [],
  ...extra,
});
const attention = {
  id: `attention:${id}`,
  domain: "tasks",
  kind: "attention",
  priority: "normal",
  title: "Pay the plumber",
  summary: "The invoice is due Friday.",
  preview: [{ label: "Amount", value: "$120" }],
  action: { label: "Open Tasks", to: "/tasks" },
};
const question = {
  id: `mail-question:${id}`,
  domain: "mail",
  kind: "review",
  priority: "person_review",
  title: "Answer a question about Mail",
  summary: `Is this a receipt? Account ${id}; thread ${thread}.`,
  action: { label: "Answer in Mail", to: `/mail/review?question=${id}` },
};
const openQuestion = {
  id,
  status: "open",
  version: 3,
  reason: "Is this a receipt?",
  threadId: thread,
  options: [
    { label: "Yes", value: "yes" },
    { label: "No", value: "no" },
  ],
};

const questionPage = (items: unknown[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
  total: items.length,
});

const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function show(children: ReactNode, client = freshClient()) {
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

/** Everything besides the two answers waits behind "…". */
async function fromMenu(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: "More decision actions" }));
  fireEvent.click(screen.getByText(label));
}

/** Action results reach Sonner only; nothing on the card reports them. */
function expectNoInlineResult() {
  for (const copy of [
    /Marked resolved/,
    /Dismissed/,
    /Answer sent/,
    /no longer available/,
    /Couldn’t/,
  ])
    expect(screen.queryByText(copy)).toBeNull();
}

beforeEach(() => {
  h.live = true;
  Platform.OS = "web";
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("reads every page of a workspace's work items and notes an unavailable source", async () => {
  h.listAgentAccessWorkItems
    .mockResolvedValueOnce(page([attention], { nextCursor: "next" }))
    .mockResolvedValueOnce(page([question], { unavailableDomains: ["tasks"] }));
  await expect(readWorkItems(h as never, "tasks")).resolves.toEqual({
    items: [attention, question],
    unavailable: true,
  });
  expect(h.listAgentAccessWorkItems).toHaveBeenNthCalledWith(1, { domain: "tasks", limit: 10 });
  expect(h.listAgentAccessWorkItems).toHaveBeenNthCalledWith(2, {
    domain: "tasks",
    limit: 10,
    cursor: "next",
  });
});

it("closes to the page the review opened over, in the same workspace only", () => {
  expect(reviewExit("tasks")).toBe("/tasks/decisions");
  expect(reviewExit("tasks", "/tasks?view=today")).toBe("/tasks?view=today");
  // The return goes through dispatch, so an aliased page opens its Expo screen.
  expect(reviewExit("mail", "/mail?view=questions")).toBe("/mail/decisions?view=questions");
  expect(reviewExit("calendar", "/calendar?follow=0&view=day")).toBe("/calendar?view=day&follow=0");
  for (const unsafe of ["/mail?thread=x", "//evil.example/tasks", "https://evil.example/tasks"])
    expect(reviewExit("tasks", unsafe)).toBe("/tasks/decisions");
});

it("focuses an attention item, resolves it with Undo and closes to the page it opened over", async () => {
  // Once resolved, the item leaves the workspace's work items.
  h.listAgentAccessWorkItems.mockResolvedValueOnce(page([attention])).mockResolvedValue(page([]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  h.updateAttentionItem
    .mockResolvedValueOnce({ id, version: 3 })
    .mockResolvedValueOnce({ id, version: 4 });
  show(<ItemReview workspace="tasks" item={`attention:${id}`} returnTo="/tasks?view=today" />);
  expect(await screen.findByRole("heading", { name: "Pay the plumber" })).toBeVisible();
  expect(screen.getByText("The invoice is due Friday.")).toBeVisible();
  expect(screen.getByText("$120")).toBeVisible();
  const resolve = screen.getByRole("button", { name: "Mark done: Pay the plumber" });
  await waitFor(() => expect(resolve).toBeEnabled());
  fireEvent.click(resolve);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks?view=today"));
  expect(h.listAttentionItems).toHaveBeenCalledWith({
    domain: "tasks",
    id,
    status: "open",
    limit: 1,
  });
  expect(h.updateAttentionItem).toHaveBeenCalledWith("tasks", id, {
    expectedVersion: 2,
    status: "resolved",
  });
  expect(h.toast.loading).toHaveBeenCalledWith("Resolving…");
  const [title, options] = h.toast.success.mock.calls[0] as [
    string,
    { id: string; action: { onClick: () => void } },
  ];
  expect(title).toBe("Marked resolved");
  // The refresh after the answer is not a gone item.
  expect(h.toast.info).not.toHaveBeenCalled();
  expect(options.id).toBe("toast");
  options.action.onClick();
  await waitFor(() =>
    expect(h.updateAttentionItem).toHaveBeenLastCalledWith("tasks", id, {
      expectedVersion: 3,
      status: "open",
    }),
  );
  await waitFor(() => expect(lastAnnouncement().text).toBe("Change undone"));
  expectNoInlineResult();
});

it("reports a changed attention item and keeps the review open", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([{ ...attention, domain: "calendar" }]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  h.updateAttentionItem.mockRejectedValueOnce(
    new ApiClientError({ code: "conflict", message: "changed", status: 409 }),
  );
  show(<ItemReview workspace="calendar" item={`attention:${id}`} />);
  const dismiss = await screen.findByRole("button", { name: "Dismiss: Pay the plumber" });
  await waitFor(() => expect(dismiss).toBeEnabled());
  fireEvent.click(dismiss);
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("Item changed", {
      id: "toast",
      description: "It changed since it loaded. Check the latest version.",
    }),
  );
  expect(h.updateAttentionItem).toHaveBeenCalledWith("calendar", id, {
    expectedVersion: 2,
    status: "dismissed",
  });
  expect(h.replace).not.toHaveBeenCalled();
  expectNoInlineResult();
});

it("answers a Mail question by its choice and leaves for the Mail decisions", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  h.answerMailQuestion.mockResolvedValue({});
  show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  expect(await screen.findByText("Is this a receipt?")).toBeVisible();
  // The work item's summary names internal ids, so the card shows the question's own reason.
  expect(screen.queryByText(/Account/)).toBeNull();
  await fromMenu("Read it");
  expect(h.push).toHaveBeenCalledWith(`/mail?thread=${thread}`);
  fireEvent.click(screen.getByRole("button", { name: "Yes: Is this a receipt?" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.answerMailQuestion).toHaveBeenCalledWith(id, {
    answer: "yes",
    expectedVersion: 3,
    generalize: false,
  });
  expect(h.toast.success).toHaveBeenCalledWith("Answer sent", { id: "toast" });
  expect(h.toast.info).not.toHaveBeenCalled();
  expectNoInlineResult();
});

it("sends a typed answer and reports a failure without leaving", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions.mockResolvedValue(questionPage([{ ...openQuestion, options: [] }]));
  h.answerMailQuestion.mockRejectedValueOnce(
    new ApiClientError({ code: "not_found", message: "gone", status: 404 }),
  );
  show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  const send = await screen.findByRole("button", { name: "Send answer: Is this a receipt?" });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Your answer" }), {
    target: { value: " Keep it " },
  });
  fireEvent.click(send);
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith(
      "The decision changed. Check the latest proposal.",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(h.answerMailQuestion).toHaveBeenCalledWith(id, {
    answer: "Keep it",
    expectedVersion: 3,
    generalize: false,
  });
  expect(h.replace).not.toHaveBeenCalled();
  expectNoInlineResult();
});

it("closes a review that is gone with one Sonner notice", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([]));
  show(<ItemReview workspace="calendar" item={`attention:${id}`} returnTo="/calendar?view=day" />);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/calendar?view=day"));
  expect(h.toast.info).toHaveBeenCalledTimes(1);
  expect(h.toast.info).toHaveBeenCalledWith("Review unavailable", {
    description: "This review is no longer available. It may already be resolved.",
  });
  expectNoInlineResult();
});

it("says it couldn't check a missing review when a source is unavailable", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([], { unavailableDomains: ["tasks"] }));
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks/decisions"));
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t check this review", expect.anything());
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("offers Retry when the review can't be read", async () => {
  h.listAgentAccessWorkItems.mockRejectedValueOnce(Error("offline")).mockResolvedValue(page([]));
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t load this review", expect.anything()),
  );
  const [, options] = h.toast.error.mock.calls[0] as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() => expect(h.listAgentAccessWorkItems).toHaveBeenCalledTimes(2));
});

it("leaves a Mail rule to the decision deck and opens other items' own screens", async () => {
  const rule = { ...question, id: `mail-rule:${id}`, title: "Review this rule" };
  const reconnect = {
    ...attention,
    id: `reconnect:mail:${id}`,
    title: "Reconnect Work for Mail",
    action: { label: "Reconnect", to: "/settings?section=connections" },
  };
  h.listAgentAccessWorkItems.mockResolvedValue(page([rule, reconnect]));
  const view = show(<ItemReview workspace="mail" item={`mail-rule:${id}`} />);
  await waitFor(() => expect(h.listAgentAccessWorkItems).toHaveBeenCalled());
  expect(screen.queryByRole("heading")).toBeNull();
  view.unmount();
  show(<ItemReview workspace="mail" item={`reconnect:mail:${id}`} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Reconnect: Reconnect Work for Mail" }),
  );
  expect(h.push).toHaveBeenCalledWith("/settings?page=connections");
  fireEvent.click(screen.getByRole("button", { name: "Later: Reconnect Work for Mail" }));
  expect(h.replace).toHaveBeenCalledWith("/mail/decisions");
});

it("opens a blocked Mail turn as the questions it asked", async () => {
  const run = {
    ...question,
    id: `mail-run:${id}`,
    title: "Mail needs your input",
    summary: "A Mail maintenance turn settled with questions.",
    action: { label: "Review Mail", to: "/mail/review" },
  };
  h.listAgentAccessWorkItems.mockResolvedValue(page([run, question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  show(<ItemReview workspace="mail" item={`mail-run:${id}`} />);
  expect(await screen.findByText("Is this a receipt?")).toBeVisible();
  expect(screen.queryByText("Mail needs your input")).toBeNull();
});

it("lists the open Mail questions and leaves when none are waiting", async () => {
  h.listAgentAccessWorkItems.mockResolvedValueOnce(page([question, attention]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  const view = show(<MailQuestionsReview />);
  expect(await screen.findByText("Is this a receipt?")).toBeVisible();
  expect(screen.queryByText("Pay the plumber")).toBeNull();
  view.unmount();
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention]));
  show(<MailQuestionsReview />);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.toast.info).toHaveBeenCalledWith("No Mail questions", {
    description: "Nothing is waiting for your answer.",
  });
});

it("reports an Undo that lost to a newer change and a failed update", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([{ ...attention, domain: null }]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  h.updateAttentionItem
    .mockResolvedValueOnce({ id, version: 3 })
    .mockRejectedValueOnce(new ApiClientError({ code: "conflict", message: "x", status: 409 }))
    .mockRejectedValueOnce(Error("offline"));
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  const dismiss = await screen.findByRole("button", { name: "Dismiss: Pay the plumber" });
  await waitFor(() => expect(dismiss).toBeEnabled());
  fireEvent.click(dismiss);
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  const [title, options] = h.toast.success.mock.calls[0] as [
    string,
    { action: { onClick: () => void } },
  ];
  expect(title).toBe("Dismissed");
  options.action.onClick();
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("It changed again since. Nothing was undone.", {
      id: "toast",
      action: undefined,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Mark done: Pay the plumber" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("Couldn’t update this item", {
      id: "toast",
      description: "Nothing was confirmed. You can retry.",
    }),
  );
  expectNoInlineResult();
});

it("drops the result of an answer that lands after the account changed", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention, question]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  h.updateAttentionItem.mockImplementationOnce(async () => {
    h.live = false;
    return { id, version: 3 };
  });
  h.answerMailQuestion.mockImplementationOnce(async () => {
    h.live = false;
    throw Error("offline");
  });
  const view = show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  const resolve = await screen.findByRole("button", { name: "Mark done: Pay the plumber" });
  await waitFor(() => expect(resolve).toBeEnabled());
  fireEvent.click(resolve);
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast"));
  view.unmount();
  h.live = true;
  show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  fireEvent.click(await screen.findByRole("button", { name: "No: Is this a receipt?" }));
  await waitFor(() =>
    expect(h.toast.dismiss.mock.calls.filter(([toastId]) => toastId === "toast")).toHaveLength(2),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.replace).not.toHaveBeenCalled();
});

it("answers from the question list, reads it again and leaves with the last one", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  h.answerMailQuestion.mockResolvedValue({});
  show(<MailQuestionsReview />);
  fireEvent.click(await screen.findByRole("button", { name: "Yes: Is this a receipt?" }));
  await waitFor(() => expect(h.listAgentAccessWorkItems.mock.calls.length).toBeGreaterThan(1));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("shows an item without its own action as a card that can only wait", async () => {
  const bare = { ...attention, id: `reconnect:tasks:${id}`, action: null };
  h.listAgentAccessWorkItems.mockResolvedValue(page([bare]));
  show(<ItemReview workspace="tasks" item={`reconnect:tasks:${id}`} />);
  expect(await screen.findByRole("heading", { name: "Pay the plumber" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Later: Pay the plumber" })).toBeEnabled();
  // Its fields are in sight already, so there is no menu that would only offer to show them.
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

/** A client whose cache already holds a workspace's work items, read a moment ago. */
function cachedClient(workspace: string, items: unknown[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  client.setQueryData(["decisions", "demo", "work-items", workspace], {
    items,
    unavailable: false,
  });
  return client;
}

it("reads afresh on open even when a recent page without the item is cached", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />, cachedClient("tasks", []));
  expect(await screen.findByRole("heading", { name: "Pay the plumber" })).toBeVisible();
  expect(h.listAgentAccessWorkItems).toHaveBeenCalledTimes(1);
  expect(h.replace).not.toHaveBeenCalled();
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("keeps the review open with Retry when the fresh read fails over a cached page", async () => {
  h.listAgentAccessWorkItems.mockRejectedValueOnce(Error("offline"));
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />, cachedClient("tasks", []));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t load this review", expect.anything()),
  );
  expect(h.replace).not.toHaveBeenCalled();
  expect(h.toast.info).not.toHaveBeenCalled();
  // A successful read that confirms the item is gone still closes the review.
  h.listAgentAccessWorkItems.mockResolvedValue(page([]));
  const [, options] = h.toast.error.mock.calls[0] as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks/decisions"));
  expect(h.toast.info).toHaveBeenCalledWith("Review unavailable", expect.anything());
});

it("waits for a fresh read before saying no Mail questions are waiting", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  show(<MailQuestionsReview />, cachedClient("mail", []));
  expect(await screen.findByText("Is this a receipt?")).toBeVisible();
  expect(h.replace).not.toHaveBeenCalled();
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("does not leave the questions when their fresh read fails", async () => {
  h.listAgentAccessWorkItems.mockRejectedValue(Error("offline"));
  show(<MailQuestionsReview />, cachedClient("mail", []));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t load this review", expect.anything()),
  );
  expect(h.replace).not.toHaveBeenCalled();
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("offers Retry when an item's own details can't be read", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention]));
  h.listAttentionItems
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue([{ id, version: 2 }]);
  const view = show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t load this item", {
      id: `attention-demo-${id}`,
      action: { label: "Retry", onClick: expect.any(Function) },
    }),
  );
  expect(screen.getByRole("button", { name: "Mark done: Pay the plumber" })).toBeDisabled();
  const [, options] = h.toast.error.mock.calls[0] as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Mark done: Pay the plumber" })).toBeEnabled(),
  );
  view.unmount();
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue(questionPage([openQuestion]));
  show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t load these questions", {
      id: "mail-questions-demo",
      action: { label: "Retry", onClick: expect.any(Function) },
    }),
  );
  const [, retry] = h.toast.error.mock.calls.at(-1) as [
    string,
    { action: { onClick: () => void } },
  ];
  retry.action.onClick();
  expect(await screen.findByRole("button", { name: "Yes: Is this a receipt?" })).toBeVisible();
  expectNoInlineResult();
});

it("opens the question's conversation through the native link opener on iPhone", async () => {
  Platform.OS = "ios";
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  await fromMenu("Read it");
  expect(h.offerLink).toHaveBeenCalledWith({ kind: "conversation", id: thread });
  expect(h.push).not.toHaveBeenCalled();
});

it("renews the read-failure toast on every failed Retry and dismisses it once a read succeeds", async () => {
  h.listAgentAccessWorkItems
    .mockRejectedValueOnce(Error("offline"))
    .mockRejectedValueOnce(Error("still offline"))
    .mockResolvedValue(page([attention]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  const failures = () =>
    h.toast.error.mock.calls.filter(([title]) => title === "Couldn’t load this review");
  const retry = (attempt: number) =>
    (failures()[attempt] as [string, { action: { onClick: () => void } }])[1].action.onClick();
  await waitFor(() => expect(failures()).toHaveLength(1));
  retry(0);
  await waitFor(() => expect(failures()).toHaveLength(2));
  expect(h.toast.dismiss).not.toHaveBeenCalledWith("work-items-demo-tasks");
  retry(1);
  expect(await screen.findByRole("heading", { name: "Pay the plumber" })).toBeVisible();
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("work-items-demo-tasks"));
});

it("closes to the decisions when the return address does not parse", () => {
  expect(reviewExit("tasks", "/\\[")).toBe("/tasks/decisions");
});

it("keeps actions off until a reopened review has read the item's current version", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention, question]));
  let releaseAttention: (value: unknown) => void = () => {};
  h.listAttentionItems.mockReturnValueOnce(new Promise((done) => (releaseAttention = done)));
  const client = cachedClient("tasks", [attention]);
  client.setQueryData(["decisions", "demo", "attention", "tasks", id], [{ id, version: 1 }]);
  h.updateAttentionItem.mockResolvedValue({ id, version: 3 });
  show(<ItemReview workspace="tasks" item={`attention:${id}`} />, client);
  const resolve = await screen.findByRole("button", { name: "Mark done: Pay the plumber" });
  // The cached version 1 is on screen, but the read of the current one has not finished.
  expect(resolve).toBeDisabled();
  releaseAttention([{ id, version: 2 }]);
  await waitFor(() => expect(resolve).toBeEnabled());
  fireEvent.click(resolve);
  await waitFor(() =>
    expect(h.updateAttentionItem).toHaveBeenCalledWith("tasks", id, {
      expectedVersion: 2,
      status: "resolved",
    }),
  );
});

it("answers the current version after an outcome nobody could confirm", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([question]));
  h.listMailQuestions
    .mockResolvedValueOnce(questionPage([openQuestion]))
    .mockResolvedValue(questionPage([{ ...openQuestion, version: 4 }]));
  h.answerMailQuestion.mockRejectedValueOnce(Error("timeout")).mockResolvedValue({});
  show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  fireEvent.click(await screen.findByRole("button", { name: "No: Is this a receipt?" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm this decision. You can retry.",
      expect.anything(),
    ),
  );
  await waitFor(() => expect(h.listMailQuestions).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "No: Is this a receipt?" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "No: Is this a receipt?" }));
  await waitFor(() =>
    expect(h.answerMailQuestion).toHaveBeenLastCalledWith(id, {
      answer: "no",
      expectedVersion: 4,
      generalize: false,
    }),
  );
});

it("navigates once: an answer that lands after Later or after the screen left stays put", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention, question]));
  h.listAttentionItems.mockResolvedValue([{ id, version: 2 }]);
  let finish: (value: unknown) => void = () => {};
  h.updateAttentionItem.mockReturnValueOnce(new Promise((done) => (finish = done)));
  const view = show(<ItemReview workspace="tasks" item={`attention:${id}`} />);
  const resolve = await screen.findByRole("button", { name: "Mark done: Pay the plumber" });
  await waitFor(() => expect(resolve).toBeEnabled());
  fireEvent.click(resolve);
  await fromMenu("Later");
  expect(h.replace).toHaveBeenCalledTimes(1);
  finish({ id, version: 3 });
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  expect(h.replace).toHaveBeenCalledTimes(1);
  view.unmount();
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  let answered: (value: unknown) => void = () => {};
  h.answerMailQuestion.mockReturnValueOnce(new Promise((done) => (answered = done)));
  const mail = show(<ItemReview workspace="mail" item={`mail-question:${id}`} />);
  const yes = await screen.findByRole("button", { name: "Yes: Is this a receipt?" });
  await waitFor(() => expect(yes).toBeEnabled());
  fireEvent.click(yes);
  mail.unmount();
  answered({});
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Answer sent", { id: "toast" }));
  expect(h.replace).toHaveBeenCalledTimes(1);
});

it("closes as gone when the item's own read finds it no longer open", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([attention]));
  h.listAttentionItems.mockResolvedValue([]);
  show(<ItemReview workspace="tasks" item={`attention:${id}`} returnTo="/tasks?view=today" />);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/tasks?view=today"));
  expect(h.replace).toHaveBeenCalledTimes(1);
  expect(h.toast.info).toHaveBeenCalledWith("Review unavailable", {
    description: "This review is no longer available. It may already be resolved.",
  });
});

it("closes a Mail turn quietly when this screen answered its last question", async () => {
  const run = {
    ...question,
    id: `mail-run:${id}`,
    title: "Mail needs your input",
    action: { label: "Review Mail", to: "/mail/review" },
  };
  h.listAgentAccessWorkItems.mockResolvedValue(page([run, question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  h.answerMailQuestion.mockImplementationOnce(async () => {
    h.listAgentAccessWorkItems.mockResolvedValue(page([]));
    return {};
  });
  show(<ItemReview workspace="mail" item={`mail-run:${id}`} />);
  const yes = await screen.findByRole("button", { name: "Yes: Is this a receipt?" });
  await waitFor(() => expect(yes).toBeEnabled());
  fireEvent.click(yes);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.toast.success).toHaveBeenCalledWith("Answer sent", { id: "toast" });
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("reports an unreadable Mail source with Retry instead of an empty question list", async () => {
  h.listAgentAccessWorkItems
    .mockResolvedValueOnce(page([], { unavailableDomains: ["mail"] }))
    .mockResolvedValue(page([question]));
  h.listMailQuestions.mockResolvedValue(questionPage([openQuestion]));
  show(<MailQuestionsReview />);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t check Mail questions", {
      id: "mail-questions-unchecked",
      description: "Mail couldn’t be read. Try again shortly.",
      action: { label: "Retry", onClick: expect.any(Function) },
    }),
  );
  expect(h.replace).not.toHaveBeenCalled();
  expect(h.toast.info).not.toHaveBeenCalled();
  const [, options] = h.toast.error.mock.calls.find(
    ([title]) => title === "Couldn’t check Mail questions",
  ) as [string, { action: { onClick: () => void } }];
  options.action.onClick();
  expect(await screen.findByText("Is this a receipt?")).toBeVisible();
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("mail-questions-unchecked"));
});

const stackItem = {
  ...question,
  id: "mail-questions:open",
  title: "Sort 2 Mail conversations",
  action: { label: "Sort conversations", to: "/mail?view=questions" },
};
const places = [
  { label: "Keep active", value: "active" },
  { label: "Keep for reference", value: "reference" },
  { label: "Not important", value: "noise" },
];
const filing = (n: number, answer = "reference") => ({
  ...openQuestion,
  id: `30000000-0000-4000-8000-00000000000${n}`,
  kind: "needs_disposition",
  version: 1,
  threadId: `40000000-0000-4000-8000-00000000000${n}`,
  reason: "nohmi doesn't know what you want done with it.",
  options: places,
  conversation: {
    from: `Sender ${n}`,
    receivedAt: "2025-04-02T12:00:00.000Z",
    subject: `Subject ${n}`,
  },
  suggestion: { answer, reason: "It came from an automated address." },
});

it("shows filing questions as one card at a time and saves the suggested place", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([stackItem]));
  // Every page is read, and other kinds of question wait their turn in the same stack.
  h.listMailQuestions
    .mockResolvedValueOnce(questionPage([filing(1)], "next"))
    .mockResolvedValueOnce(questionPage([filing(2), { ...filing(3), kind: "needs_owner" }]))
    .mockResolvedValue(questionPage([filing(2)]));
  h.answerMailQuestion.mockResolvedValue({});
  show(<MailQuestionsReview />);
  expect(await screen.findByText("Subject 1")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Subject 1 · Sender 1 · .*Read it$/ })).toBeVisible();
  // The next question already lies under this one, out of reach until this one is answered.
  const next = within(screen.getByTestId("next-decision"));
  expect(next.getByText("Subject 2")).toBeInTheDocument();
  expect(next.getByText("It came from an automated address.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Subject 2/ })).toBeNull();
  expect(screen.getByText("1 of 3")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Read it$/ }));
  expect(h.push).toHaveBeenCalledWith(`/mail?thread=${filing(1).threadId}`);
  fireEvent.click(screen.getByRole("button", { name: "Keep for reference: Keep for reference?" }));
  await waitFor(() => expect(screen.queryByTestId("next-decision")).toBeNull());
  expect(screen.getByText("Subject 2")).toBeVisible();
  expect(h.answerMailQuestion).toHaveBeenCalledWith(filing(1).id, {
    answer: "reference",
    expectedVersion: 1,
    expectedReceivedAt: filing(1).conversation.receivedAt,
    generalize: false,
  });
  expect(h.toast.success).toHaveBeenCalledWith("Keep for reference", { id: "toast" });
});

it("accepts every suggestion at once, with the place the person picked instead", async () => {
  h.listAgentAccessWorkItems.mockResolvedValueOnce(page([stackItem])).mockResolvedValue(page([]));
  h.listMailQuestions
    .mockResolvedValueOnce(questionPage([filing(1), filing(2)]))
    .mockResolvedValue(questionPage([]));
  h.answerMailQuestions.mockResolvedValue({
    answered: [{ id: filing(1).id }, { id: filing(2).id }],
    skipped: [],
  });
  show(<MailQuestionsReview />);
  await fromMenu("Another place");
  fireEvent.click(screen.getByRole("radio", { name: "Not important" }));
  expect(screen.getByRole("button", { name: "Not important: Not important?" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Accept all 2 suggestions" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.answerMailQuestions).toHaveBeenCalledTimes(1);
  expect(h.answerMailQuestions).toHaveBeenCalledWith({
    answers: [
      {
        questionId: filing(1).id,
        answer: "noise",
        expectedVersion: 1,
        expectedReceivedAt: filing(1).conversation.receivedAt,
      },
      {
        questionId: filing(2).id,
        answer: "reference",
        expectedVersion: 1,
        expectedReceivedAt: filing(2).conversation.receivedAt,
      },
    ],
  });
  expect(h.toast.loading).toHaveBeenCalledWith("Sorting 2 conversations…");
  expect(h.toast.success).toHaveBeenCalledWith("2 conversations sorted", { id: "toast" });
  expect(screen.queryByText(/sorted/)).toBeNull();
});

it("says when only part of a batch was saved, or none was confirmed", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([stackItem]));
  h.listMailQuestions.mockResolvedValue(questionPage([filing(1), filing(2)]));
  h.answerMailQuestions
    .mockResolvedValueOnce({ answered: [{ id: "elsewhere" }], skipped: [{}] })
    .mockRejectedValueOnce(Error("offline"));
  show(<MailQuestionsReview />);
  const accept = await screen.findByRole("button", { name: "Accept all 2 suggestions" });
  fireEvent.click(accept);
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("1 of 2 conversations sorted", {
      id: "toast",
      description: "The rest changed since they loaded. Check what still waits.",
    }),
  );
  await waitFor(() => expect(accept).toBeEnabled());
  fireEvent.click(accept);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t confirm every conversation was sorted", {
      id: "toast",
      description: "Check what still waits.",
    }),
  );
  expect(h.replace).not.toHaveBeenCalled();
});

it("opens a linked question on top, and leaves once every card is left for later", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([stackItem]));
  h.listMailQuestions.mockResolvedValue(questionPage([filing(1), filing(2)]));
  show(<ItemReview workspace="mail" item={`mail-question:${filing(2).id}`} returnTo="/mail" />);
  fireEvent.click(await screen.findByRole("button", { name: /^Later: / }));
  // The batch covers only what still shows, and one card needs no batch.
  expect(await screen.findByText("Subject 1")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Accept all/ })).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: /^Later: / })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: /^Later: / }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail"));
  expect(h.answerMailQuestion).not.toHaveBeenCalled();
});

it("keeps the card design for the last question and finishes without a notice", async () => {
  let open = [filing(1), filing(2)];
  h.listAgentAccessWorkItems.mockImplementation(async () => page(open.length ? [stackItem] : []));
  h.listMailQuestions.mockImplementation(async () => questionPage(open));
  h.answerMailQuestion.mockImplementation(async (answered: string) => {
    open = open.filter((entry) => entry.id !== answered);
    return {};
  });
  show(<MailQuestionsReview />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Keep for reference: Keep for reference?" }),
  );
  await screen.findByText("Subject 2");
  const last = screen.getByRole("button", { name: "Keep for reference: Keep for reference?" });
  expect(screen.getByText("It came from an automated address.")).toBeVisible();
  await waitFor(() => expect(last).toBeEnabled());
  fireEvent.click(last);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.answerMailQuestion).toHaveBeenCalledTimes(2);
  expect(h.toast.info).not.toHaveBeenCalled();
});

it("asks any other question after the stack, one at a time", async () => {
  const other = { ...question, id: `mail-question:${id}` };
  h.listAgentAccessWorkItems.mockResolvedValue(
    page([stackItem, other, { ...other, id: "mail-question:second" }]),
  );
  h.listMailQuestions.mockResolvedValue(questionPage([filing(1), openQuestion]));
  show(<MailQuestionsReview />);
  fireEvent.click(await screen.findByRole("button", { name: /^Later: / }));
  expect(await screen.findByText("Is this a receipt?")).toBeVisible();
  expect(screen.queryByText("Keep for reference?")).toBeNull();
  expect(h.replace).not.toHaveBeenCalled();
});

it("leaves once the other questions are answered and the filing cards were left for later", async () => {
  const other = { ...question, id: `mail-question:${id}` };
  let items = [stackItem, other];
  h.listAgentAccessWorkItems.mockImplementation(async () => page(items));
  h.listMailQuestions.mockResolvedValue(questionPage([filing(1), openQuestion]));
  h.answerMailQuestion.mockImplementation(async () => {
    items = [stackItem];
    return {};
  });
  show(<MailQuestionsReview />);
  fireEvent.click(await screen.findByRole("button", { name: /^Later: / }));
  await screen.findByText("Is this a receipt?");
  const choice = screen.getByRole("button", { name: "Yes: Is this a receipt?" });
  await waitFor(() => expect(choice).toBeEnabled());
  fireEvent.click(choice);
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
});

it("reports a changed or unconfirmed card, and stays quiet after the account changed", async () => {
  h.listAgentAccessWorkItems.mockResolvedValue(page([stackItem]));
  h.listMailQuestions.mockResolvedValue(
    questionPage([{ ...filing(1), conversation: undefined }, filing(2)]),
  );
  h.answerMailQuestion
    .mockRejectedValueOnce(new ApiClientError({ code: "conflict", message: "x", status: 409 }))
    .mockRejectedValueOnce(Error("offline"))
    .mockImplementationOnce(async () => {
      h.live = false;
      return {};
    });
  show(<MailQuestionsReview />);
  const yes = await screen.findByRole("button", {
    name: "Keep for reference: Keep for reference?",
  });
  fireEvent.click(yes);
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith(
      "The decision changed. Check the latest proposal.",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  await waitFor(() => expect(yes).toBeEnabled());
  fireEvent.click(yes);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm this decision. You can retry.",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  await waitFor(() => expect(yes).toBeEnabled());
  fireEvent.click(yes);
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast"));
  expect(h.toast.success).not.toHaveBeenCalled();
});
