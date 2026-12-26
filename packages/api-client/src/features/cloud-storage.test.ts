import { expect, it, vi } from "vitest";
import { createCloudStorageApiClient } from "./cloud-storage.js";

const base = "/v1/cloud-storage";
function client(answer: unknown = {}) {
  const request = vi.fn(async (_path: string, _init?: RequestInit) => answer);
  return { request, api: createCloudStorageApiClient(request as never) };
}

it("reads storage, and asks for a new reading without a body", async () => {
  const { api, request } = client();
  await api.getCloudStorage();
  await api.refreshCloudStorage();
  await api.addICloud();
  expect(request.mock.calls).toEqual([
    [base],
    [`${base}/refresh`, { method: "POST" }],
    [`${base}/icloud`, { method: "POST" }],
  ]);
});

it("answers with the provider's page to open", async () => {
  const { api, request } = client({ url: "https://www.dropbox.com/oauth2/authorize" });
  await expect(api.connectCloud({ provider: "dropbox", reach: "files" })).resolves.toBe(
    "https://www.dropbox.com/oauth2/authorize",
  );
  expect(request).toHaveBeenCalledWith(`${base}/connect`, {
    method: "POST",
    body: '{"provider":"dropbox","reach":"files"}',
  });
});

it("keeps an account's id inside its own part of the address", async () => {
  const { api, request } = client();
  await api.updateCloudAccount("a/b", { agentAccess: "off" });
  await api.disconnectCloud("a/b");
  await api.answerCloudQuestion("a/b", { kind: "empty_trash", yes: false });
  await api.takeBackCloudAnswer("a/b", "empty_trash");
  const one = `${base}/accounts/a%2Fb`;
  expect(request.mock.calls).toEqual([
    [one, { method: "PATCH", body: '{"agentAccess":"off"}' }],
    [one, { method: "DELETE" }],
    [`${one}/answers`, { method: "POST", body: '{"kind":"empty_trash","yes":false}' }],
    [`${one}/answers/empty_trash`, { method: "DELETE" }],
  ]);
});

it("searches with only what was asked, and opens a file whose id needs escaping", async () => {
  const { api, request } = client();
  await api.searchCloudFiles({ q: "tax & rent", accountId: undefined, sort: "largest" } as never);
  await api.openCloudFile("one", "id:a b");
  expect(request.mock.calls).toEqual([
    [`${base}/files?q=tax+%26+rent&sort=largest`],
    [`${base}/accounts/one/file?file=id%3Aa+b`],
  ]);
});

it("hands back the change itself when asking for, reading and undoing one", async () => {
  const change = { id: "batch" };
  const { api, request } = client({ change });
  const input = { accountId: "one", reason: "Old.", files: [{ id: "x", trash: true as const }] };
  await expect(api.changeCloudFiles(input)).resolves.toBe(change);
  await expect(api.getCloudChange("batch")).resolves.toBe(change);
  await expect(api.undoCloudChange("batch")).resolves.toBe(change);
  await api.answerCloudChange("batch", true);
  expect(request.mock.calls).toEqual([
    [`${base}/changes`, { method: "POST", body: JSON.stringify(input) }],
    [`${base}/changes/batch`],
    [`${base}/changes/batch/undo`, { method: "POST" }],
    [`${base}/changes/batch/answer`, { method: "POST", body: '{"yes":true}' }],
  ]);
});
