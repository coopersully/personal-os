import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type createWaitlist, waitlistConfirmInput, waitlistInput } from "../auth/waitlist.js";
import type { AppEnv } from "../types.js";
import { parseBody } from "./support.js";

/** The public page posts either JSON or a plain form, which works without scripts. */
export function registerWaitlistRoutes(
  app: Hono<AppEnv>,
  waitlist: ReturnType<typeof createWaitlist>,
) {
  app.post("/v1/waitlist", bodyLimit({ maxSize: 32 * 1024 }), async (context) => {
    const formPost = context.req
      .header("content-type")
      ?.startsWith("application/x-www-form-urlencoded");
    const entry = formPost
      ? waitlistInput.parse(await context.req.parseBody())
      : await parseBody(context, waitlistInput);
    await waitlist.request(entry);
    return formPost
      ? context.text("Check your email to confirm your waitlist request.")
      : context.body(null, 204);
  });
  app.post("/v1/waitlist/confirm", bodyLimit({ maxSize: 1024 }), async (context) => {
    const { token } = await parseBody(context, waitlistConfirmInput);
    await waitlist.confirm(token);
    return context.body(null, 204);
  });
}
