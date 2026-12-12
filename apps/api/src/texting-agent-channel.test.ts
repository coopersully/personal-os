import { describe, expect, it } from "vitest";
import { runChannel } from "./texting-agent-channel.js";

type Run = Parameters<typeof runChannel>[1];
const run = (ids: string[]) =>
  ({ connectionId: "c", inputMessageIds: ids, userId: "u" }) as unknown as Run;
const tx = (sources: string[]) =>
  ({
    select: () => ({ from: () => ({ where: async () => sources.map((source) => ({ source })) }) }),
  }) as unknown as Parameters<typeof runChannel>[0];

describe("runChannel", () => {
  it("answers by SMS when the run has no input", async () => {
    await expect(runChannel(tx([]), run([]))).resolves.toBe("sms");
  });

  it("follows where every input arrived", async () => {
    await expect(runChannel(tx(["nohmi", "nohmi"]), run(["a", "b"]))).resolves.toBe("app");
    await expect(runChannel(tx(["provider"]), run(["a"]))).resolves.toBe("sms");
  });

  it("refuses to guess with mixed or missing inputs", async () => {
    await expect(runChannel(tx(["nohmi", "provider"]), run(["a", "b"]))).resolves.toBeNull();
    await expect(runChannel(tx(["nohmi"]), run(["a", "b"]))).resolves.toBeNull();
  });
});
