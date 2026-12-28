import { expect, it, vi } from "vitest";
import { createComputersApiClient } from "./computers.js";

it("sends each request to the computer it is about, with a body only when there is one", async () => {
  const action = { id: "action" };
  const request = vi.fn(async (_path: string, _init?: RequestInit) => ({ action }));
  const api = createComputersApiClient(request as never);
  await api.listComputers();
  await api.startComputerPairing();
  await api.updateComputer("a/b", { name: "Studio" });
  await api.removeComputer("a/b");
  await api.setComputerAccess("a/b", { connectionId: "app", level: "look" });
  await expect(api.runComputerAction("a/b", { kind: "wake" })).resolves.toBe(action);
  await api.answerComputerQuestion({ id: "question", answer: "yes" });
  const one = "/v1/computers/a%2Fb";
  expect(request.mock.calls).toEqual([
    ["/v1/computers"],
    ["/v1/computers/pairings", { method: "POST" }],
    [one, { method: "PATCH", body: '{"name":"Studio"}' }],
    [one, { method: "DELETE" }],
    [`${one}/access`, { method: "PUT", body: '{"connectionId":"app","level":"look"}' }],
    [`${one}/actions`, { method: "POST", body: '{"kind":"wake"}' }],
    ["/v1/computers/answers", { method: "POST", body: '{"id":"question","answer":"yes"}' }],
  ]);
});
