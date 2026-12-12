import { expect, it, vi } from "vitest";
import { type ChatDecision, decisionReply } from "./decision-reply";

const schedule: ChatDecision = {
  id: "original",
  title: "Move to 3:30?",
  primary: "Move",
  secondary: "Keep as is",
  binary: true,
  run: vi.fn(),
};

it.each([
  ["Yeah, move it!", "primary"],
  ["no, keep as is", "secondary"],
  ["go ahead", "primary"],
  ["leave it", "secondary"],
  ["no, move it", undefined],
  ["yes, keep as is", undefined],
  ["move it?", undefined],
  ["move it if Maya agrees", undefined],
])("interprets the complete answer %s", (text, side) => {
  expect(decisionReply(text, schedule)).toBe(side);
});
it("requires a named choice for a decision with more than two options", () => {
  const choice = { ...schedule, binary: false };
  expect(decisionReply("yes", choice)).toBeUndefined();
  expect(decisionReply("no", choice)).toBeUndefined();
  expect(decisionReply("Move", choice)).toBe("primary");
  expect(choice.run).not.toHaveBeenCalled();
});

it("never interprets keep it as is as moving a task to Someday", () => {
  const stale = { ...schedule, primary: "Keep", secondary: "Someday" };
  expect(decisionReply("keep it as is", stale)).toBe("primary");
  expect(decisionReply("Someday", stale)).toBe("secondary");
});
