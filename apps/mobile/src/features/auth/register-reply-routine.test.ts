import { expect, it } from "vitest";
import { routineId } from "./register-reply-routine";

const id = "trig_12345678901";

it("extracts Claude API trigger IDs from the endpoint or bare ID", () => {
  expect(routineId(id)).toBe(id);
  expect(routineId(`https://api.anthropic.com/v1/claude_code/routines/${id}/fire`)).toBe(id);
  expect(routineId("private-token")).toBe("");
  expect(routineId("https://example.com/fire")).toBe("");
});
