// @vitest-environment jsdom
import type { MailThreadSummary } from "@personal-os/domain";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { RowAction } from "../../components/row-action-button";

const h = vi.hoisted(() => ({
  viewed: undefined as undefined | ((thread: { id: string }) => Promise<void>),
  mark: vi.fn(),
  snooze: vi.fn(),
  until: new Date("2026-12-24T14:00:00Z"),
}));
vi.mock("./triage", () => ({
  useMailTriage: () => ({
    markViewed: h.mark,
    snooze: h.snooze,
    actions: (
      thread: MailThreadSummary,
      { onLeave, onSnooze }: { onLeave: () => void; onSnooze: () => void },
    ) => [
      { id: "star", label: "Star", onPress: vi.fn() },
      { id: "archive", label: `Archive ${thread.unread ? "unread" : "read"}`, onPress: onLeave },
      { id: "snooze", label: "Snooze", onPress: onSnooze },
    ],
  }),
}));
vi.mock("./reader", () => ({
  MailReader: (props: {
    actions: RowAction[];
    sheet: ReactNode;
    compose: boolean;
    onViewed: typeof h.viewed;
  }) => {
    h.viewed = props.onViewed;
    return (
      <div data-compose={props.compose}>
        {props.actions.map((action) => (
          <button key={action.id} type="button" onClick={action.onPress}>
            {action.label}
          </button>
        ))}
        {props.sheet}
      </div>
    );
  },
}));
vi.mock("./snooze-sheet", () => ({
  SnoozeSheet: ({ choose, close }: { choose: (until: Date) => void; close: () => void }) => (
    <>
      <button type="button" onClick={() => choose(h.until)}>
        Tomorrow
      </button>
      <button type="button" onClick={close}>
        Not now
      </button>
    </>
  ),
}));

import { LinkedConversation } from "./linked-conversation";

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("lets a linked conversation be archived or snoozed on the version it was read at", async () => {
  const close = vi.fn();
  const thread = { id: "one", unread: true } as MailThreadSummary;
  const read = { ...thread, unread: false };
  render(<LinkedConversation thread={thread} close={close} />);
  expect(screen.queryByRole("button", { name: "Star" })).toBeNull();
  h.mark.mockResolvedValueOnce(null).mockResolvedValueOnce(read);
  await act(async () => h.viewed?.(thread));
  expect(screen.getByRole("button", { name: "Archive unread" })).toBeVisible();
  await act(async () => h.viewed?.(thread));
  press("Archive read");
  expect(close).toHaveBeenCalledOnce();
  press("Snooze");
  press("Not now");
  expect(screen.queryByRole("button", { name: "Tomorrow" })).toBeNull();
  press("Snooze");
  press("Tomorrow");
  expect(h.snooze).toHaveBeenCalledExactlyOnceWith(read, h.until, close, "snooze");
});
