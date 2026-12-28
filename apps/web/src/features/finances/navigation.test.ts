// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { financeSectionFromPath } from "./navigation.js";

vi.mock("../../api.js", () => ({
  api: {
    getFinanceConversationUnread: vi
      .fn()
      .mockResolvedValue({ unreadCount: "0", readThroughSequence: "0", latestAgentSequence: "0" }),
    getFinanceConversationReadiness: vi.fn().mockResolvedValue({ canSend: false }),
    getFinanceConfiguration: vi
      .fn()
      .mockResolvedValue({ capabilities: { budget: { state: "needs_input" } } }),
  },
}));

it("maps period review addresses to the overview", () => {
  expect(financeSectionFromPath("/finances/reviews/period-1")).toBe("overview");
});
