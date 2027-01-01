# Public documentation and Twilio submission

Status: merged repository implementation; production publication and provider verification require evidence.
Contact details reviewed December 29, 2026.

## Public contract

John Cooper Sullivan operates nohmi. Use `hello@nohmi.xyz` for general questions and
`support@nohmi.xyz` for help, SMS, privacy, security and account requests. Account emails use
`noreply@nohmi.xyz` as the production sender and direct replies to `support@nohmi.xyz`.
Cloudflare Email Routing forwards all three addresses to the operator’s verified inbox.
Keep the destination private. After routing changes, send a separate test to each alias
and confirm delivery in the inbox.

Keep Cloudflare’s [email obfuscation exception](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/)
around each public contact link so the address and action work without JavaScript.
The two public aliases are readable by automated clients too. Leave the zone settings intact.

`nohmi.xyz` is the site: the landing page at `/` and the public documents. The app lives at
`app.nohmi.xyz`, where `/` opens Today or sign-in. `deploy/nginx.conf` decides by host name and sends
each address to the side that owns it, so older app links on `nohmi.xyz` still open the app. Any other
host, such as a local run or the browser tests, serves both, with the landing at `/welcome/`.
On the app, authenticated visitors to `/`, `/login`, `/signup`, or `/forgot-password` redirect to `/today`.
Normal login opens `/today`, while a newly authenticated protected-link flow returns to its
validated local destination. Public document pages remain accessible with or without a session.
Email verification/reset links remain compatible; empty token parameters are ignored. Password reset clears cached account and
workspace data after session revocation, including for a signed-in visitor. The PWA starts at `/today` and the native desktop
entry remains the application. Public page headers link home and to `/login`.

| Path | Purpose |
| --- | --- |
| `/about/` | Product identity, mission, workspaces, operator |
| `/manifesto/` | Why nohmi exists, in Cooper's voice, with sources |
| `/docs/` | Docs front page: search, every docs page, the manifesto, design research and policies |
| `/docs/<page>/` | One subject: getting started, each workspace, agents, everyday parts, reference, technical spec |
| `/docs/guide/` | The former one-page guide; forwards each chapter to the page that replaced it |
| `/docs/search-index.json` | The words docs search looks through |
| `/docs/research/<essay>/` | A published design research essay, rendered from `docs/design/research/<essay>.md` |
| `/privacy/` | Collection, use, sharing, SMS consent, retention, rights requests |
| `/terms/` | Service agreement, acceptable use, agents, SMS, limitations |
| `/data-use/` | Plain-language data and agent-access explanation |
| `/sms/` | Program disclosures, exact consent copy, enrollment, STOP/START/HELP |
| `/support/` | Working contact and request instructions |

Use the **actual deployed APP_BASE_URL** plus these paths for submission; do not substitute an API
origin, localhost, or an unverified product domain. The documentation has no JavaScript or account
requirement. Edit reviewed content in `apps/web/content/public`; the web export's public site step renders nine documents, the docs pages, the published research essays and the former guide's
forwarding page through the shared public shell, linked to the export's compiled stylesheets; nginx serves directory indexes before the app
fallback. Extensionless public URLs redirect to a relative trailing-slash path, preserving the
visitor's HTTPS origin behind the gateway rather than exposing the container's HTTP port.
`deploy/mac-mini/public-nginx.test.mjs` exercises the document redirects and directory indexes using
the production nginx image and configuration. The PWA navigation fallback excludes these paths. Full document links intentionally use
anchors, not client-side routing. The sign-in footer and SMS enrollment link to the same documents.

The landing is rendered from `LandingPage` in the same step into `welcome/index.html`, so it and
its policy links stay readable without JavaScript. `landing-entry.tsx` is its own small browser
bundle: it hydrates that markup and loads none of the signed-in app. Edit the React component
rather than a second copy of the landing text. Browser acceptance
covers the landing, the nine documents, every docs page and the former guide address
with JavaScript disabled on desktop and mobile. The nginx route test separately covers the document paths, a guide and an essay path included.

The docs (January 1, 2027) replaced the one long guide with a page for each subject. Each page is
`content/public/docs/<slug>.md`: a `# Title`, one introducing line, then Markdown. Three kinds of picture
go on a line of their own: `::phones name: Caption. | name: Caption.`, `::screen name: Caption.` for a
computer, and `::diagram name` for a drawing from `docs-diagrams.tsx`. Captures live in
`public/brand/docs/` (see `public/brand/SOURCES.md`) and always use the demo person, never a real account.

`docs-pages.ts` lists the pages in reading order with the words people may search for. The contents,
previous and next, the front page, the sitemap and the static delivery contract all follow that list, so a
new page needs a Markdown file and one entry. `docs-page.test.tsx` fails on an unlisted page, a missing
picture, a link that lands nowhere, or an anchor search and the page disagree about.

Search covers every docs page by section, the published essays and the policies. The generator writes
`/docs/search-index.json`, and `content/public/docs.js` (inlined into the docs and essays) fetches it when
someone opens search. Without JavaScript the search button stays hidden and every page reads the same.

Links into the former guide keep working. `content/public/docs-former-guide.js` runs on `/docs/guide/` and
`/docs/` and sends `#<chapter>` and `#<chapter>-<section>` to the page in `chapterPages`. Without
JavaScript `/docs/guide/` continues to `/docs/`.

Design research essays are written in `docs/design/research/` and published by name in
`content/public/research.json`, in series order. Publishing is deliberate: an essay reaches the site
only once its file name is added there, after Cooper has read it. The generator drops the title and
the `- Status:` style bookkeeping list under it, takes the summary from a `Thesis:` line or the first
paragraph of the thesis section, takes the series number and sources from the research README's
table, and renders the rest with `react-markdown` (raw HTML skipped). Links to another published
essay stay on the site; any other repository path opens on GitHub. A listed essay that has no file
fails the build. `sitemap.xml` is generated with the pages, so a new essay needs no other change.
Each published name adds a desktop and mobile case to `e2e/public-documentation.spec.ts`.
These cases follow the hub link with JavaScript disabled, verify metadata and navigation,
and return to the research shelf. Repeated headings share a base slug with numbered suffixes.

The docs describe the app as it ships and must stay consistent with the short pages people and agents read
inside nohmi, `packages/domain/src/guide.ts`: change both when behavior changes. Say what is not there yet
on the page where someone would look for it.

Every generated document carries a canonical URL, Open Graph and Twitter card tags and JSON-LD,
using the production origin. `public/robots.txt` is maintained by hand; `sitemap.xml` is generated
from the rendered pages into the export. Landing images declare their intrinsic size and load lazily below
the first screen. A browser that already installed the worker keeps it until it is updated.

The external category is **“a personal harness.”** The landing page, about page, guide, and
authentication brand panel explain context, tools, and controls in plain language.
External light blue stays scoped to public/unauthenticated brand surfaces; product chrome stays
neutral. Quoted consent, legal commitments, and external identities retain their required form.

The product mission follows `docs/product/master-design.md`; public copy must distinguish intent
from deployed capability. Do not promise universal autonomous execution, immediate erasure, a fixed
retention deadline, certifications, or every external AI provider's training practices without
verified support. Privacy/terms now establish an adult service, no data sales or third-party
advertising, and non-transferable SMS consent. Changes to those commitments require policy review.
The operator should review jurisdiction-specific legal requirements before treating these general
terms as a complete legal program; no jurisdiction, arbitration scheme, or legal entity was invented.

## Waitlist and invitations

The public form collects a name, email and intended use. Resend delivers a 30-minute confirmation link. Opening the link shows a confirmation button. Submitting it consumes the single-use token and admits the normalized email if it is eligible. The API deletes undelivered challenges on failure and purges expired ones at startup and every minute. Earlier unverified entries must confirm before an owner can use the waitlist invitation flow.

Public requests open together with the browser confirmation page: the API accepts them only when its `waitlistRequests` configuration is set, and the release that ships the page sets it, so no one receives a link the web app cannot open.

An owner issues an invitation for the verified address from account settings. The invitation records its delivery when it is issued: only an invitation created after the address confirmed its waitlist request is emailed and marked `waitlist_email`. A manual invitation stays manual even if the address joins the waitlist later; it redeems without a phone check and keeps ordinary email verification. Configured owners can still create the first account without a code after confirming a waitlist request. The emailed signup link opens registration with the saved name and email. The invitee requests a Twilio Verify code and submits it with their password. Both web shells remove the invitation fragment before startup. If the early script is unavailable, the signup form reads and replaces the fragment while preserving the return destination. A signed-in redirect or account recovery discards the pending invitation. Reopening the clean signup URL requires manual entry. Account creation encrypts the normalized phone, claims its keyed fingerprint and consumes the invitation together. Phone verification needs `TWILIO_VERIFY_SERVICE_SID`; without it the phone endpoint returns 503 even if Twilio account credentials are set. A code Verify no longer holds asks the invitee to send another code. The fingerprint uses `APP_ENCRYPTION_KEY`, so see the rotation warning in `docs/deployment.md`. Before serving requests, the API seals and clears any account phones saved by migration 0222. Agent Texting has its own consent and enrollment flow.

The request endpoint returns 429 after three attempts per recipient in 15 minutes, including failed sends. This limit is local to each API instance. Delivery failure returns 503. A successful request means the mail provider accepted the message. Only confirming its link can admit an address.

### Signup database upgrades

Main through 0228 keeps its existing receipts. The four waitlist SQL files follow in slots 0220 through 0223 (journal entries 34 through 37, snapshots 0034 through 0037). `0224_invitation_delivery` follows as journal entry 38 with snapshot 0038. Databases with a published waitlist prefix after finance glance keep those original receipts. Startup checks the exact prefix timestamps and SQL hashes, then applies the missing main and waitlist migrations in order. Restore rehearsal uses the same plan. Do not run an older binary against a reconciled alternate ledger without verifying its compatibility. Recheck these slots and the snapshot chain whenever main advances.

## Actual Twilio integration

- `packages/connectors/src/twilio.ts` is the only Twilio SDK boundary: Verify SMS challenge/check,
  Programmable Messaging submission, message timestamp lookup, and signed webhook validation.
- `apps/api/src/texting/service.ts` owns enrollment, consent history, guarded agent sends, inbound
  messages, delivery updates, disconnect, provider STOP/START, and provider error 21610 handling.
- `apps/api/src/routes/texting.ts` exposes authenticated account flows and signed, payload-bounded
  inbound/status webhooks. Workspace services and MCP tools use this boundary, not Twilio directly.
- `apps/mobile/src/features/settings/texting.tsx` has the unchecked, optional enrollment checkbox in Agent
  Texting and profile number enrollment. It sends a Verify code only after consent, then activates
  the connection after verification. `packages/domain/src/texting.ts` versions the consent text;
  October 7 disclosures use `2026-10-07-v2`. Enrollment submits that explicit version;
  stale or missing versions are rejected before writing a challenge or contacting Twilio. This
  makes a cached older app refresh and show current consent instead of recording a newer version
  that the visitor never saw. Existing consent rows are not rewritten or treated as
  having accepted this new version. Enrollment fields and cancellation stay disabled while a
  verification request is pending, so a late result cannot reopen a canceled number change. Verification completion copies the challenge's recorded
  version, so a deployment between the two steps cannot relabel an older acceptance. Completion
  atomically claims a still-pending, unexpired challenge in the connection transaction, so a late
  provider approval cannot activate a cancelled challenge or replace accepted consent. Changing
  the number starts with an unchecked consent checkbox.
- First outbound agent/maintenance messages include STOP instructions. Existing body/segment
  limits are unchanged. HELP responses are a **Twilio Messaging Service configuration requirement**,
  not a newly implemented app response. STOP/START are mirrored locally; START is not enrollment.
- SMS bodies and consent/delivery records are stored. Disconnect does not delete history.
  Authorized agents can receive account-scoped SMS history. Published privacy disclosures cover
  Twilio/carrier processing and external agents without claiming end-to-end SMS encryption.

## Sender type and registration

The existing deployment contract specifies a **shared toll-free sender**. Use Toll-Free Verification
for that number. A US local ten-digit sender would instead require the appropriate A2P 10DLC brand
and campaign registration. Check the live number type and registration before choosing a form;
policy pages alone do not establish approved messaging capability. Twilio Verify is a separate
verification service; do not describe its code traffic as proof of a registered conversational sender.

Suggested description (reconcile with enabled production workflows and selected use case):

> nohmi is a personal organization application operated by John Cooper Sullivan. Registered users
> optionally enroll their own mobile number in authenticated settings and verify it by SMS.
> Authorized agents send conversational messages, reminders, workspace updates, and questions
> about the user's tasks, calendar, mail, and finances. This is account-related, non-marketing
> traffic. No purchased lists or third-party advertising are used. Frequency varies with user
> activity. Users can reply STOP to unsubscribe or HELP for help.

Suggested message flow:

> Users sign in, open Settings → Texting (or the profile phone-number controls), enter their
> own US or Canadian number, and select an unchecked consent checkbox. The disclosure identifies
> nohmi, message types, variable frequency, possible message/data charges, STOP and HELP, optional
> consent, and Privacy Policy/Terms/SMS links. Users request a verification code and enter it to
> connect the number. Account creation does not require SMS enrollment. The public SMS page
> explains this flow; the authenticated screen is the actual opt-in mechanism.

Use `/privacy/` for PrivacyPolicyUrl and `/terms/` for TermsAndConditionsUrl; include `/sms/` for
program details and `/` for the product website (`/about/` expands on its mission). Supply the full HTTPS URLs. Confirm all
required registration details (legal name, business type, address, country, website, registration
identifier if required, contact, volume, number ownership) using the operator's real information.
Do not infer business identifiers or make up message volumes.

Illustrative samples for comparison with actual enabled templates, not evidence of sent messages:

- `nohmi: Your task review is ready. Open nohmi to review it. Reply STOP to unsubscribe.`
- `nohmi: Is yesterday's dinner reimbursable? Reply yes, no, or unsure.`

Use a question/reply sample only if that workflow is enabled and verified for the submitted sender.
Include any actual first-party link format and indicate embedded links accurately in the form.
Use anonymized samples, never real financial records or private message contents.

## Required evidence before submission or enabling production messaging

1. Deploy this build and fetch every public URL in a signed-out browser and with JavaScript disabled.
   Verify HTTPS, response content, links, and unrestricted access through the actual public edge.
   Test an installed PWA after the new service worker activates as well as a fresh browser.
2. Capture the **actual deployed enrollment screens**, including profile enrollment, unchecked
   consent, all disclosures and policy links, and the verification step. Make redacted screenshots
   publicly accessible and supply their exact URLs for the authenticated opt-in flow. The narrative
   `/sms/` page is not a replacement for that evidence. Do not publish account details or codes.
3. Configure the Messaging Service's Advanced Opt-Out and HELP response to identify nohmi and give
   `support@nohmi.xyz` as the support contact. Suggested HELP text:
   `nohmi: For help email support@nohmi.xyz. Message frequency varies. Message and data rates
   may apply. Reply STOP to unsubscribe.` Review opt-in confirmations for the program name,
   frequency, rates, and STOP/HELP. The app currently adds STOP to the first program message but
   does not send a dedicated enrollment-confirmation SMS. If the submitted recurring program
   requires a welcome/confirmation message, implement it through the durable Texting send path
   or verify an approved provider-managed equivalent before submission; a Verify code is not a
   program welcome message. Toll-free carrier STOP/START behavior can override customizable
   responses; test what actually arrives. Verify the Verify Service friendly name identifies nohmi.
4. With an explicitly consenting test number, prove verification, an authorized message, its signed
   delivery callback, HELP, STOP suppression, START restoration, and disconnect behavior. Verify
   country permissions for the actual supported regions. Do not send test messages without consent.
5. Confirm the registered use case, samples, actual templates, public policies, and opt-in evidence
   match. Submit only after the operator identity and live sender configuration are verified. Record
   the provider result; do not label an unsubmitted or pending campaign approved.

Current gaps: no live account/number inspection, public deployment evidence, opt-in screenshots,
HELP/confirmation behavior evidence, real-phone smoke, or provider approval was established
by this documentation change. Green local tests cannot prove any of those provider/production facts.
The operator owns final legal review, provider configuration, submission, and the consented smoke.

## Sources

Requirements were checked against Twilio's official documentation on October 7, 2026:

- [Toll-Free Verification onboarding](https://help.twilio.com/articles/13264118705051-Required-Information-for-Toll-Free-Verification)
- [Toll-free verification API](https://www.twilio.com/docs/messaging/api/tollfree-verification-resource)
- [SMS consent sharing rejection](https://www.twilio.com/docs/api/errors/30521)
- [A2P 10DLC required information](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/collect-business-info)
- [Messaging policy](https://www.twilio.com/en-us/legal/messaging-policy)
- [Advanced Opt-Out and toll-free behavior](https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out)

Recheck current requirements before submitting; acceptance depends on the full application and
review, not just these pages.

## Verification evidence

### Final merged source

[PR #237 — Add public product and policy pages](https://github.com/coopersully/personal-os/pull/237)
merged on October 11 at `933e5b8cf52abc908711e5910f8c3b161b975f52`. Its final source head
`b4511c839de50a8baadfa79602a865947ed357c7` has successful repository-contract, lint,
Node-quality, browser-acceptance, macOS/Windows desktop, and required CI checks.
These final hosted results supersede the incomplete branch-verification status in the dated
attempts below. They do not turn those earlier attempts into passes or establish production
publication, installed-PWA acceptance, live messaging behavior, or provider approval.

### Historical branch attempts

During the initial October 7, 2026 documentation pass, the 25 focused Texting UI/domain/database tests passed, as did all 18 public
documentation browser checks across desktop and mobile. Sign-in checks were repeated successfully
for visual inspection. The web production build, web/API type checks, and E2E type check passed.
The seven built documents matched source and contained no scripts or broken public-document links.

`pnpm verify` passed its lint and type-check stages, then failed in the coverage test run: 332 of
333 test files passed (3,370 passing tests). The existing Tasks lifecycle/Trash/restore test timed out
finding its cancelled task; it passed when rerun by itself. Full coverage and the repository-wide
build/E2E stages are therefore not claimed as passing. The focused build and browser results above
are separate evidence, not a substitute for a green repository-wide gate.

The subsequent landing/authentication and shared-layout refinement passed 24 focused unit/UI tests
and all 24 desktop/mobile public-page browser checks. Browser coverage includes no-JavaScript
access, shared navigation and cards, footer contrast, direct sign-up/back/refresh, and authenticated
return paths. The web production build and type check passed. All seven production documents
reference an existing compiled stylesheet, contain no scripts, and include the shared system-dark
theme tokens. Desktop and mobile screenshots were inspected after the final spacing/contrast fixes.

The later October 7 repository-wide `pnpm verify` attempt passed lint/infrastructure checks and workspace
type checks, then reported timeout failures in unchanged Calendar/goals/Finance tests and Task
migration tests. Five of seven UI failures passed on focused rerun; the other two passed using
the repository's existing CI timeout (20 seconds versus the local five seconds). The broad run
was stopped after the additional migration timeouts. It did not complete coverage or the subsequent
repository-wide build/E2E stages and must not be reported as green. No timeout or coverage settings
were changed; the successful focused web build and 24 browser checks are separate evidence.
