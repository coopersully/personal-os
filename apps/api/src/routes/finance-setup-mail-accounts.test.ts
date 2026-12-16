import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerFinanceSetupMailAccountRoutes } from "./finance-setup-mail-accounts.js";

const owner = "00000000-0000-4000-8000-000000000001";
const findId = "00000000-0000-4000-8000-000000000002";
function fixture(scopes = ["finances:read", "finances:write", "mail:read"]) {
  const app = new Hono<AppEnv>();
  const context = { userId: owner };
  const mailAccounts = {
    getFinanceMailAccounts: vi
      .fn()
      .mockResolvedValue({ mailConnected: true, finds: [], scan: null }),
    // Starting a look only queues it; the route returns at once with its progress.
    scanFinanceMailAccounts: vi
      .fn()
      .mockResolvedValue({ mailConnected: true, finds: [], scan: { state: "queued" } }),
    answerFinanceMailAccount: vi.fn().mockResolvedValue({ find: { id: findId } }),
  };
  app.use("*", async (c, next) => {
    c.set("principal", {
      actorId: owner,
      actorType: "user",
      userId: owner,
      scopes: new Set(scopes),
    } as never);
    c.set("requestId", "mail-accounts-route");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceSetupMailAccountRoutes({
    app,
    mailAccounts: mailAccounts as never,
    authorize: vi.fn().mockResolvedValue(context),
  });
  return { app, mailAccounts, context };
}
const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

it("reads, scans and answers for the authenticated owner without caching", async () => {
  const f = fixture();
  const read = await f.app.request("/v1/finances/setup/mail-accounts");
  expect(read.status).toBe(200);
  expect(read.headers.get("cache-control")).toBe("no-store");
  expect(f.mailAccounts.getFinanceMailAccounts).toHaveBeenCalledWith(owner);
  const started = await f.app.request("/v1/finances/setup/mail-accounts/scan", post({}));
  expect(started.status).toBe(200);
  expect(await started.json()).toMatchObject({ scan: { state: "queued" } });
  expect(f.mailAccounts.scanFinanceMailAccounts).toHaveBeenCalledWith(f.context);
  const answer = { revision: 1, answer: "not_mine" };
  const response = await f.app.request(
    `/v1/finances/setup/mail-accounts/${findId}/answer`,
    post(answer),
  );
  expect(response.status).toBe(200);
  expect(f.mailAccounts.answerFinanceMailAccount).toHaveBeenCalledWith(findId, answer, f.context);
  expect(
    (
      await f.app.request(
        `/v1/finances/setup/mail-accounts/${findId}/answer`,
        post({ ...answer, answer: "maybe" }),
      )
    ).status,
  ).toBe(400);
  expect(
    (await f.app.request("/v1/finances/setup/mail-accounts/scan", post({ userId: owner }))).status,
  ).toBe(400);
});

it("requires finance scopes", async () => {
  const f = fixture([]);
  expect((await f.app.request("/v1/finances/setup/mail-accounts")).status).toBe(403);
  expect((await f.app.request("/v1/finances/setup/mail-accounts/scan", post({}))).status).toBe(403);
});

it("does not expose or start a Mail scan with Finance scopes alone", async () => {
  const f = fixture(["finances:read", "finances:write"]);
  expect((await f.app.request("/v1/finances/setup/mail-accounts")).status).toBe(403);
  expect((await f.app.request("/v1/finances/setup/mail-accounts/scan", post({}))).status).toBe(403);
  expect(f.mailAccounts.scanFinanceMailAccounts).not.toHaveBeenCalled();
});
