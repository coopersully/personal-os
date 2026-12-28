/** Offline preview. Run from the repository root with pnpm exec tsx scripts/preview-emails.mts. */
import { readFileSync } from "node:fs";
import { type EmailEvent, transactionalEmail } from "../apps/api/src/auth/transactional-email.ts";

const token = "preview-only";
const examples = [
  { kind: "verification", token },
  { kind: "password_reset", token },
  { kind: "email_changed" },
  { kind: "waitlist", token },
  { kind: "invitation", code: token, expiresAt: "2027-01-11T17:30:00Z" },
] satisfies EmailEvent[];
const mark = readFileSync("apps/web/public/icon-192.png").toString("base64");
const messages = examples.map((event) => {
  const message = transactionalEmail("https://app.nohmi.xyz", "preview@example.test", event);
  return {
    ...message,
    html: message.html.replace(
      "https://app.nohmi.xyz/icon-192.png",
      `data:image/png;base64,${mark}`,
    ),
  };
});

// Render in an isolated frame and prevent navigation, including token lookalikes.
process.stdout.write(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>nohmi email previews</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f5f4;color:#1e1e22;font:16px/1.5 -apple-system,BlinkMacSystemFont,Arial,sans-serif}
main{max-width:910px;margin:0 auto;padding:clamp(14px,4vw,40px)}h1{font-size:24px;letter-spacing:-.5px;margin:0}
header{display:flex;align-items:center;gap:12px}p{margin:6px 0;color:#56565c;font-size:15px}
nav{display:flex;flex-wrap:wrap;gap:16px;margin:26px 0 20px}label{display:grid;gap:5px;font-size:14px;font-weight:600;min-width:0}
label:first-child{flex:1 1 270px}select{padding:9px 10px;background:white;color:inherit;border:1px solid #949494;border-radius:9px;font:inherit;font-weight:400;font-size:16px;max-width:100%;min-width:0;min-height:44px}
section{margin:auto;overflow:hidden;border-radius:16px;background:white;border:1px solid #d9d9dc}
address{font-style:normal;padding:18px 22px;font-size:15px;color:#55555a;border-bottom:1px solid #dedede;overflow-wrap:anywhere}strong{display:block;font-size:18px;color:#1e1e22;letter-spacing:-.3px}
iframe{width:100%;border:0;display:block}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:16px/1.55 ui-monospace,monospace;padding:22px;margin:0}
</style></head>
<body><main>
<header><h1>nohmi email previews</h1></header>
<p>Five sample messages. Links are inactive. No email is sent.</p>
<nav aria-label="Preview settings">
<label>Message<select id="message"></select></label>
<label>Width<select id="width"><option value="100%">Desktop</option><option value="390px">Phone</option><option value="320px">Small phone</option></select></label>
<label>View<select id="view"><option value="light">Light</option><option value="dark">Dark</option><option value="blocked">No images</option><option value="plain">Plain text</option></select></label>
</nav>
<section><address><strong aria-live="polite"></strong>nohmi &lt;noreply@nohmi.xyz&gt;</address>
<iframe title="Message body" sandbox="allow-same-origin"></iframe><pre hidden></pre></section>
</main>
<script>
const messages=${JSON.stringify(messages).replaceAll("<", "\\u003c")};
const pick=selector=>document.querySelector(selector);
const chooser=pick('#message'),width=pick('#width'),view=pick('#view'),frame=pick('iframe'),plain=pick('pre');
messages.forEach(({subject},i)=>chooser.add(new Option(subject,i)));
function resize(){frame.style.height='1px';frame.style.height=frame.contentDocument.documentElement.scrollHeight+'px'}
frame.onload=()=>{frame.contentDocument.querySelectorAll('a').forEach(a=>a.removeAttribute('href'));resize()};
function render(){
const message=messages[chooser.value];
pick('section').style.maxWidth=width.value;
pick('strong').textContent=message.subject;
plain.hidden=view.value!=='plain';plain.textContent=message.text;
frame.style.display=plain.hidden?'block':'none';
const html=message.html.replace('@media (prefers-color-scheme: dark)',view.value==='dark'?'@media all':'@media not all');
frame.srcdoc=view.value==='blocked'?html.replace(/<img[^>]+>/g,''):html;
}
window.addEventListener('resize',resize);
pick('nav').addEventListener('change',render);
render();
</script></body></html>`);
