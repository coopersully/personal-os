import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const config = readFileSync(resolve(root, "apps/api/src/config.ts"), "utf8");
const providerHttp = readFileSync(resolve(root, "packages/connectors/src/http.ts"), "utf8");
const google = readFileSync(resolve(root, "packages/connectors/src/google.ts"), "utf8");
const icloud = readFileSync(resolve(root, "packages/connectors/src/icloud.ts"), "utf8");
const mailMcp = readFileSync(resolve(root, "apps/mcp/src/tools/mail.ts"), "utf8");

function rejectContract(source, pattern, description) {
  if (pattern.test(source)) {
    throw new Error(`Provider network contract forbids ${description}.`);
  }
}

if (!/connectionTimeout:\s*PROVIDER_REQUEST_TIMEOUT_MS/.test(icloud)) {
  throw new Error("iCloud IMAP must use the shared provider connection timeout.");
}

if (!/host:\s*"imap\.mail\.me\.com"[\s\S]*?port:\s*993/.test(icloud)) {
  throw new Error("iCloud IMAP must declare imap.mail.me.com:993.");
}

if (!/gmail\.send/.test(google)) {
  throw new Error("Google Mail delivery must request explicit Gmail send authority.");
}
const smtpTransportOptions = icloud.match(
  /export function createICloudSmtpTransport[\s\S]*?nodemailer\.createTransport\(\{(?<options>[\s\S]*?)\n\s*\}\);/,
)?.groups?.options;
if (
  !smtpTransportOptions ||
  !/\bhost\s*:\s*endpoint\.host\s*\?\?\s*["']smtp\.mail\.me\.com["']/.test(smtpTransportOptions) ||
  !/\bport\s*:\s*endpoint\.port\s*\?\?\s*587\b/.test(smtpTransportOptions) ||
  !/secure:\s*false/.test(smtpTransportOptions)
) {
  throw new Error("iCloud Mail delivery must declare STARTTLS SMTP submission on port 587.");
}
if (!/requireTLS:\s*true/.test(smtpTransportOptions)) {
  throw new Error("iCloud Mail delivery must require STARTTLS before SMTP authentication.");
}
if (!/connectionTimeout:\s*PROVIDER_REQUEST_TIMEOUT_MS/.test(smtpTransportOptions)) {
  throw new Error("iCloud SMTP must use the shared provider connection timeout.");
}
const mailServerTransport = icloud.match(
  /function createMailServerSmtpTransport[\s\S]*?nodemailer\.createTransport\(\{(?<options>[\s\S]*?)\n\s*\}\);/,
)?.groups?.options;
if (
  !mailServerTransport ||
  !/requireTLS:\s*!implicitTls/.test(mailServerTransport) ||
  !/secure:\s*implicitTls/.test(mailServerTransport) ||
  !/servername:\s*server\.host/.test(mailServerTransport) ||
  !/connectionTimeout:\s*PROVIDER_REQUEST_TIMEOUT_MS/.test(mailServerTransport)
) {
  throw new Error(
    "Generic SMTP must use TLS or required STARTTLS, verify the configured host and use the shared timeout.",
  );
}
if (
  !/doSTARTTLS:\s*true/.test(icloud) ||
  !/servername:\s*server\.host/.test(icloud) ||
  !/async function pinned[\s\S]*?resolveMailServerEndpoint/.test(icloud)
) {
  throw new Error(
    "Generic IMAP must require STARTTLS or TLS, verify the configured host and pin a resolved public address.",
  );
}
rejectContract(mailMcp, /["'](?:create_mail_draft|send_mail)["']/, "Mail delivery MCP tools");

if (!/PROVIDER_REQUEST_TIMEOUT_MS\s*=\s*[\d_]+/.test(providerHttp)) {
  throw new Error("Provider HTTP must define a shared request timeout.");
}
if (
  !/GOOGLE_GMAIL_PUSH_ENABLED[\s\S]*?GOOGLE_GMAIL_PUBSUB_SUBSCRIPTION[\s\S]*?GOOGLE_GMAIL_PUSH_SERVICE_ACCOUNT/.test(
    config,
  )
) {
  throw new Error(
    "Provider operations contract requires fail-closed Gmail push runtime validation.",
  );
}

console.log("Provider runtime network contract passed.");
