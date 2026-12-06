# Public documentation

Status: required public access; shared shadcn public layout.

## User job and hierarchy

A visitor or messaging reviewer must understand what nohmi does, who operates it, how information
is handled, and what optional texting consent means before creating an account or giving consent.
Every page uses one shared product header and tonal footer. The landing page uses workspace
previews. Editorial articles and workspace guides use a campaign hero and open reading layout; guides add a responsive sidebar and inline visual walkthroughs. Legal documents retain the plain navigation and reading cards.

## Access and rendering

The browser root `/` checks the session: visitors see the product landing page, while signed-in
users redirect to `/today`. The landing page introduces the workspaces, user control, mission,
and public documents. Public document pages remain readable with or without authentication.
`/login`, `/signup`, and `/forgot-password` are separate, directly addressable authentication
pages; existing authenticated sessions redirect from these routes to `/today`. Protected deep links preserve a safe local return destination through authentication;
ordinary login opens `/today`. Existing emailed verification and reset URLs remain supported.
The installed PWA starts at `/today`; the native desktop root retains its application entry point.
Landing and authentication use the shared React design system; the static documents below do not
require that application bundle. Both landing and authentication footers expose the public pages.

`features/public-site/layout.tsx` owns the shared header, shadcn NavigationMenu, Button links,
and subtle-tone footer. All public sections align to the same `max-w-6xl`
container with `px-6 sm:px-8` gutters, 24px grid gaps, and `py-12 sm:py-16` section spacing.
Interactive workspace previews use standard shadcn Tabs. Document pages reuse
that shell with a responsive navigation/reading layout and a consistent prose rhythm.

`apps/web/content/public/*.html` owns reviewed document content. `public:generate` renders that
content through `PublicDocument` and the shared shadcn components into complete
seven legacy `apps/web/public/{about,docs,privacy,terms,data-use,sms,support}/index.html` documents
and six nested `apps/web/public/docs/{today,mail,tasks,calendar,finances,agents}/index.html` guides. Both web dev
and build regenerate them. Do not edit generated document shells. Policies remain readable without
JavaScript, session state, API availability, or application setup. Vite serves the shared stylesheet
in development and publishes its compiled asset link in production. Static pages derive their
system dark theme directly from the application's dark tokens without client scripting. Fonts are
bundled first-party assets; there are no third-party scripts. Skip links and keyboard focus remain
required. Document-only reading and print rules live in `features/public-site/documents.css`.

Sign-in links and enrollment links use document navigation. Enrollment policy links open separately
so reading a policy does not discard the number or checkbox state; the new-tab behavior is disclosed.
The app's PWA navigation fallback must not replace these documents with its authenticated shell.

The `/sms/` page explains the actual authenticated opt-in flow; it is not an enrollment form and
must never claim that viewing it constitutes consent. The checkbox remains unchecked for every new
number enrollment. Public consent copy and the authenticated form must match. See
[public documentation and submission evidence](../../engineering/public-documentation.md).

## Verification

Desktop and mobile browser tests cover every document with JavaScript disabled, directory URLs,
keyboard skip navigation, public contact/policy links, and sign-in navigation. Check narrow-screen
layout and preserve legible light/dark contrast. Static assets must also be present in the production
build. A production deployment and Twilio approval require separate evidence.

## Exterior brand and composition

The brand category and line are **“a personal harness.”** Explain it through the person's
context, tools, and controls. The landing hero says “a little less to keep in your head.” Set the headline and invitation link on Paper. Place the pottery photograph in its own block. Keep the public nav, skip link, public documentation and grouped footer. The landing page stays light in either system theme. Keep authentication presentation with its existing owner.

## Product previews

Stack Tasks, Mail, Calendar and Finances beneath the hero photograph. Each visit follows one busy person through all four workspaces. Keep the product description and section headings consistent across examples. Tell the story through photography, records, messages and decisions. Cycle examples on later visits and place the next-example control with the previews. Keep the story stable while someone reads or edits. Use four equal desktop rows of three cells, narrow gutters, square interior joins and rounded outer corners. The first block anchors the workspace name and description at the upper leading corner and its named guide link at the lower trailing corner. The whole block shares that one link. Center the agent identity and bubble together, and center the device independently. See the [workspace row review checks](../design-kit.html#workspace-rows). The second shows the agent’s message for this story. The third contains the interactive device preview. On narrow screens, stack the three blocks in that same order before the next workspace. Align the header controls to the content edges at the top. As the glass pill docks, inset the logo and sign-in equally. Run the mobile Tasks list and record editor inside the phone with disposable sample records. Frame Mail and Calendar in the laptop and Finances in the tablet. On static HTML, provide the capture and working guide links. Pair each agent’s circular portrait and name with a proactive suggestion in the shared Texting message bubble. Follow the Manage Mail reply decision pattern for the cinema example. Visitors can select a suggestion, edit it, write their own, defer or simulate sending. Keep all preview edits local. Use standard rounding on inset surfaces and photography. Edge-to-edge sections have square edges. The public header uses the favicon and docks into a glass pill as the visitor scrolls. Keep access controls and the invitation requirement easy to find.

The application cursor is adapted from Cooper’s portfolio worktree (`7399f03`, `src/lib/dot-cursor.ts`). Preserve native text/resize/action semantics, keyboard and touch fallbacks, forced-color/high-contrast opt-out, and reduced-motion behavior; remove all listeners and restore the native cursor on unmount.


### Document layout families

About, Guide, and Support use the company editorial layout: a quiet campaign hero,
large typography, the n tile, open prose, and compact product navigation.
Privacy, Terms, Data Use, and Texting Terms retain the plain policy reading layout.
New document types must explicitly opt into the editorial family; unknown types default to policy.
Agent-texting campaign messages always align left; only the person's replies align right,
including the compact composition on mobile.

Decorative article heroes use the app mark from the canonical SVG beside the heading.

### Workspace guide coverage

The public guide describes Today and each workspace with purpose, direct workflows, authorized
agent operations, rationale, an example, and capability limits. Its October 23 content was checked
against `docs/product/workspaces.md` (target), `docs/engineering/workspace-agent-capabilities.md`
and `workspace-agent-execution.md` (source capabilities), and `docs/product/implementation-log.md`
(especially October 19 Finance approval boundaries, which supersede older agent-approval wording).
Keep availability conditional on deployed account/provider capabilities; do not promote local test
coverage into production certification. Retain explicit human approval for active Finance budgets,
Mail uncertain-send recovery, Tasks import ownership, and provider-specific Calendar limitations.

The guide is a static, independently addressable page family: `/docs/`, `/docs/today/`,
`/docs/mail/`, `/docs/tasks/`, `/docs/calendar/`, `/docs/finances/`, and `/docs/agents/`.
Use a shared sticky guide sidebar on desktop and compact wrapping navigation on mobile.
Workspace pages show actual product fixture screenshots with useful captions and full-size links.
Place screenshots with manual instructions and separate labeled examples beside manual and agent instructions. Use workspace components for manual work and Texting bubbles for conversations;
keep it noninteractive, and preserve the distinction from product screenshots. Keep workspace icons
in the shared identity component. The generator and production/dev route lists share guide metadata.

Guide prose uses explicit build-time placement markers for screenshots and examples. Preserve the reading sequence: purpose, manual instructions and screenshot, manual example, agent instructions and example, then rationale. Do not collect all visuals above the guide.

### October 29 integration scope

The campaign and guide source integrates with current session routing, account controls and authentication forms. Earlier auth-form restyling is superseded by the current Account presentation owner. The optional premiere fixture overlay is retained only in historical commit `b397f08f`; it is excluded from this integration because current Finance fixtures expanded beyond its original assumptions. Campaign screenshots remain checked-in captures of the earlier disposable UI, not proof of current live provider behavior.
