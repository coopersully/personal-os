import { describe, expect, it } from "vitest";
import { connectionReturn, withoutConnectionReturn } from "./connection-return";

describe("connector returns", () => {
  it("reads an attempt or a restart and drops them from the address", () => {
    expect(connectionReturn("?connection_attempt=abc")).toEqual({ kind: "attempt", id: "abc" });
    expect(connectionReturn("?connection_result=restart_required")).toEqual({ kind: "restart" });
    expect(connectionReturn("?connection_result=other")).toBeNull();
    expect(connectionReturn("")).toBeNull();
    expect(withoutConnectionReturn("?connection_attempt=abc&keep=1")).toBe("?keep=1");
    expect(withoutConnectionReturn("?replay=1")).toBe("");
    expect(withoutConnectionReturn("")).toBe("");
  });
});
