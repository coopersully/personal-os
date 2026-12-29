import type { EmailMessage } from "../email-delivery.js";

export type EmailEvent =
  | { kind: "verification"; code: string; token: string }
  | { kind: "password_reset"; token: string }
  | { kind: "email_changed" }
  | { kind: "waitlist"; token: string }
  | { kind: "invitation"; code: string; expiresAt: string };

const invitationDate = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "UTC",
});

// Only server-issued tokens and the configured app origin enter action URLs.
// Keep signup and waitlist secrets in fragments so the web server never receives them.
function content(origin: string, event: EmailEvent) {
  switch (event.kind) {
    case "verification":
      return {
        subject: "Confirm your nohmi email",
        heading: "Confirm your email",
        preview: "Your code is inside. It works for 30 minutes.",
        body: "Type this code in nohmi, or use the button.",
        code: event.code,
        timing: "The code works for 30 minutes and the button for 24 hours.",
        action: "Confirm email",
        url: `${origin}/?verifyEmail=${encodeURIComponent(event.token)}`,
        note: "If you didn’t request this, you can ignore this email.",
      };
    case "password_reset":
      return {
        subject: "Reset your nohmi password",
        heading: "Reset your password",
        preview: "This one-time link expires in 1 hour.",
        body: "Choose a new password to get back into your nohmi account.",
        timing: "This link expires in 1 hour.",
        action: "Reset password",
        url: `${origin}/?resetPassword=${encodeURIComponent(event.token)}`,
        note: "If you didn’t request a reset, you can ignore this email. Your password won’t change.",
      };
    case "email_changed":
      return {
        subject: "Your nohmi email was changed",
        heading: "Your sign-in email changed",
        preview: "You can no longer sign in with this address.",
        body: "You can no longer use this address to sign in. If you made this change, use your new email next time.",
        timing: "",
        action: "Contact support",
        url: `${origin}/support`,
        note: "If you didn’t make this change, let us know right away.",
      };
    case "waitlist":
      return {
        subject: "Confirm your nohmi waitlist request",
        heading: "Join the nohmi waitlist",
        preview: "One step left to confirm your request.",
        body: "Open the waitlist page and confirm your email there to finish joining.",
        timing: "This link expires in 30 minutes.",
        action: "Open waitlist page",
        url: `${origin}/welcome/#waitlist-confirm=${encodeURIComponent(event.token)}`,
        note: "If you didn’t ask to join, you can ignore this email.",
      };
    case "invitation":
      return {
        subject: "Your nohmi invitation",
        heading: "You’re invited to nohmi",
        preview: "Your invitation is ready. Have your phone nearby.",
        body: "Create your account with this email address. You’ll need your phone to verify your number.",
        timing: `Your invitation expires on ${invitationDate.format(new Date(event.expiresAt))} UTC.`,
        action: "Create account",
        url: `${origin}/signup#${new URLSearchParams({ inviteCode: event.code })}`,
        note: "This invitation is just for you. Please don’t forward it.",
      };
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Render both alternatives together. The recipient is an envelope field only. */
export function transactionalEmail(
  appBaseUrl: string,
  to: string,
  event: EmailEvent,
): EmailMessage {
  const origin = new URL(appBaseUrl);
  if (!["https:", "http:"].includes(origin.protocol) || origin.username || origin.password) {
    throw new Error("Expected an HTTP(S) app origin.");
  }
  const { subject, heading, preview, body, code, timing, action, url, note } = {
    code: "",
    ...content(origin.origin, event),
  };
  const text = [heading, body, code, timing, note, action, url].filter(Boolean).join("\n\n");

  // The inline styles stand alone in clients that strip the head. Use a real link
  // with a thick border so the whole target remains clickable without CSS padding.
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(subject)}</title>
<style>
  a:focus { outline: 3px solid #1e1e22; outline-offset: 5px; }
  @media (max-width: 540px) {
    .page { padding: 16px 10px !important; }
    .letter { padding: 26px 22px !important; }
    h1 { font-size: 26px !important; }
  }
  @media (prefers-color-scheme: dark) {
    a:focus { outline-color: #f6f2ea; }
    .paper { background-color: #161618 !important; }
    .letter { background-color: #242427 !important; color: #faf9f6 !important; border-color: #404044 !important; }
    .copy { color: #e2e1dd !important; }
    .detail { color: #c1bfb9 !important; border-color: #49494d !important; }
    .action { background-color: #f6f2ea !important; border-color: #f6f2ea !important; color: #1e1e22 !important; }
  }
</style>
</head>
<body class="paper" style="margin:0;padding:0;background-color:#f6f2ea">
<div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}</div>
<table role="presentation" class="paper" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f6f2ea">
<tr><td align="center" class="page" style="padding:44px 16px">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td class="letter" align="left" style="padding:40px;background-color:#fffefa;border:1px solid #e4dfd5;border-radius:20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#1c1a17;overflow-wrap:anywhere">
<div style="font-size:20px;font-weight:600;letter-spacing:-0.5px"><img src="https://app.nohmi.xyz/icon-192.png" width="38" height="38" style="vertical-align:middle;margin-right:12px;border:0" alt="">nohmi</div>
<h1 style="font-size:30px;font-weight:650;letter-spacing:-0.6px;line-height:1.22;margin:32px 0 14px">${escapeHtml(heading)}</h1>
<p class="copy" style="font-size:17px;line-height:1.55;color:#403e39;margin:0 0 22px">${escapeHtml(body)}</p>
${
  code
    ? `<p style="font-size:34px;font-weight:650;letter-spacing:6px;line-height:1.2;margin:0 0 24px">${escapeHtml(code)}</p>
`
    : ""
}${event.kind === "email_changed" ? `<p class="copy" style="color:#403e39;font-size:17px;line-height:1.55;margin:0 0 22px">${escapeHtml(note)}</p>` : ""}
<a class="action" style="display:inline-block;background-color:#1e1e22;border:solid #1e1e22;border-width:14px 22px;border-radius:12px;font-size:16px;line-height:1.35;font-weight:600;color:#ffffff;text-decoration:none;max-width:100%;box-sizing:border-box" href="${escapeHtml(url)}">${escapeHtml(action)}</a>
${
  event.kind !== "email_changed"
    ? `<p class="detail" style="font-size:15px;line-height:1.5;margin:14px 0 0;color:#605d56">${escapeHtml(timing)}</p>
${noteBlock(note)}`
    : ""
}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
  return { to, subject, html, text };
}

function noteBlock(note: string) {
  return `<p class="detail" style="border-top:1px solid #e4dfd5;padding-top:20px;margin:26px 0 0;color:#605d56;font-size:15px;line-height:1.55">${escapeHtml(note)}</p>`;
}
