import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ StyleSheet: { create: (styles: unknown) => styles } }));
vi.mock("expo-router", () => ({ useUnstableGlobalHref: vi.fn() }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../navigation/workspace-motion", () => ({}));
vi.mock("../../theme", () => ({ radius: {} }));
vi.mock("../decisions/mail-asking", () => ({}));
vi.mock("../finances/conversation-unread", () => ({}));
vi.mock("../mail/data", () => ({}));
vi.mock("../notes/queries", () => ({}));
vi.mock("../tasks/data", () => ({}));
vi.mock("../tasks/navigation-counts", () => ({ browseScopes: {} }));
vi.mock("./navigate", () => ({}));

import { sidebarSelected } from "./sidebar-parts";

it.each([
  ["/tasks?view=today", "/tasks?view=today&priority=high", true],
  ["/tasks?view=today", "/tasks?view=all", false],
  ["/tasks/goals", "/tasks/habits", false],
  ["/notes/page?id=one", "/notes/page?id=one", true],
  ["/notes/page?id=one", "/notes/page?id=two", false],
  ["/mail", "/mail?view=all&thread=one", true],
  ["/mail", "/mail?unread=1", false],
  ["/finances/plan", "/finances/plan?view=Budget", true],
  ["/finances/plan", "/finances/plan?view=Wealth", false],
  ["/finances/assistant", "/finances/assistant?view=For+you", true],
  ["/finances/assistant?view=Activity", "/finances/assistant", false],
])(
  "matches %s against %s by destination, not filters or open records",
  (href, location, selected) => {
    expect(sidebarSelected(href, location)).toBe(selected);
  },
);
