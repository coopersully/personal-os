import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { createMailService } from "../mail/service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerMailRoutes } from "./mail.js";

it("rejects overlapping downloads before provider I/O and releases the slot afterward", async () => {
  const principal: Principal = {
    userId: crypto.randomUUID(),
    actorId: "test",
    actorType: "user",
    scopes: new Set(["mail:read"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", "test");
    await next();
  });
  app.onError(errorResponse);
  const held: ((value: unknown) => void)[] = [];
  const hold = () => new Promise((resolve) => held.push(resolve));
  const downloadAttachment = vi
    .fn()
    .mockImplementationOnce(hold)
    .mockImplementationOnce(hold)
    .mockResolvedValue({ data: "YQ==" });
  registerMailRoutes({
    app,
    mail: { downloadAttachment } as unknown as ReturnType<typeof createMailService>,
    mutationContext: () => ({ principal, requestId: "test" }),
  });
  const url = "/v1/mail/messages/message/attachments/attachment";
  // A preview and the file the person opens can overlap; a third read waits its turn.
  const both = [app.request(url), app.request(url)];
  await vi.waitFor(() => expect(held).toHaveLength(2));
  expect((await app.request(url)).status).toBe(429);
  expect(downloadAttachment).toHaveBeenCalledTimes(2);
  for (const resolve of held) resolve({ data: "YQ==" });
  for (const response of await Promise.all(both)) expect(response.status).toBe(200);
  const next = await app.request(url);
  expect(next.status).toBe(200);
  expect(next.headers.get("Cache-Control")).toBe("no-store");
});

it("passes request cancellation to the download and releases the user's slot after it stops", async () => {
  const principal: Principal = {
    userId: crypto.randomUUID(),
    actorId: "test",
    actorType: "user",
    scopes: new Set(["mail:read"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (context, next) => {
    context.set("principal", principal);
    context.set("requestId", "cancel-download");
    await next();
  });
  app.onError(errorResponse);
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  let downloadSignal: AbortSignal | undefined;
  const stopped = vi.fn();
  const downloadAttachment = vi
    .fn()
    .mockImplementationOnce((_userId, _messageId, _attachmentId, signal: AbortSignal) => {
      downloadSignal = signal;
      return new Promise((_resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            stopped();
            reject(signal.reason);
          },
          { once: true },
        );
        started();
      });
    })
    .mockResolvedValue({ data: "YQ==" });
  registerMailRoutes({
    app,
    mail: { downloadAttachment } as unknown as ReturnType<typeof createMailService>,
    mutationContext: () => ({ principal, requestId: "cancel-download" }),
  });
  const controller = new AbortController();
  const url = "/v1/mail/messages/message/attachments/attachment";
  const first = app.request(url, { signal: controller.signal });
  await ready;
  let finish!: (value: unknown) => void;
  downloadAttachment.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const other = app.request(url);
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect((await app.request(url)).status).toBe(429);
  controller.abort();
  await first;
  expect(downloadSignal?.aborted).toBe(true);
  expect(stopped).toHaveBeenCalledOnce();
  expect((await app.request(url)).status).toBe(200);
  finish({ data: "YQ==" });
  expect((await other).status).toBe(200);
  expect(downloadAttachment).toHaveBeenCalledTimes(3);
});
