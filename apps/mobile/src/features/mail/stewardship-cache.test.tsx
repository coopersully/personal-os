// @vitest-environment jsdom
import type { MailThreadStewardship } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ThreadStewardship } from "./stewardship";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  stewardship: vi.fn(),
  answer: vi.fn(async () => ({})),
  toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("react-native", async () => await import("../../../test/native"));
vi.mock("react-native-svg", async () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-router", () => ({ useFocusEffect: () => {} }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: {
      epoch: () => 0,
      api: () => ({ getMailThreadStewardship: h.stewardship, answerMailQuestion: h.answer }),
    },
  }),
}));
afterEach(cleanup);

const found = (status: "open" | "answered") =>
  ({
    disposition: null,
    obligations: [],
    questions: [
      {
        id: "q1",
        evidence: [],
        options: [{ label: "I’ll reply", value: "me" }],
        reason: "Who owns the reply to the board?",
        status,
        version: 4,
      },
    ],
  }) as unknown as MailThreadStewardship;

it("takes a question answered in its conversation out of the decisions, counts and Today", async () => {
  const load = vi.fn(async (_root: string) => []);
  // The pages that also ask or count the question stay mounted under the open conversation.
  function Behind() {
    const read = (queryKey: string[]) => ({
      queryKey,
      queryFn: () => load(queryKey.join(" ")),
      staleTime: Number.POSITIVE_INFINITY,
    });
    useQuery(read(["decisions", "owner", "mail-questions"]));
    useQuery(read(["mail", "owner", "review-status"]));
    useQuery(read(["today", "owner", "glance"]));
    useQuery(read(["mail", "owner", "messages", "thread"]));
    return null;
  }
  h.stewardship.mockResolvedValueOnce(found("open")).mockResolvedValue(found("answered"));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Behind />
      <ThreadStewardship threadId="thread" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("I’ll reply"));
  fireEvent.click(screen.getByText("Send answer"));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  const reads = (name: string) => load.mock.calls.filter(([key]) => key === name).length;
  await waitFor(() => {
    expect(reads("decisions owner mail-questions")).toBe(2);
    expect(reads("mail owner review-status")).toBe(2);
    expect(reads("today owner glance")).toBe(2);
  });
  // The conversation itself did not change, and its findings are read once, not twice.
  expect(reads("mail owner messages thread")).toBe(1);
  expect(h.stewardship).toHaveBeenCalledTimes(2);
});
