# nohmi code placement and structure

This is the placement rubric for CS-01–04 and CS-17. Apply it to new/materially changed behavior;
use the [acceptance contract](acceptance-contract.md) for migration exceptions. The detailed
[path ownership map](feature-ownership.md) resolves feature and Integration ownership.

| Responsibility | Owning location | Keep out |
| --- | --- | --- |
| Shared domain schema, invariant, source identity | `packages/domain/src/<domain>.ts` or its domain module | HTTP request objects, React state, provider SDKs, database handles |
| Authenticated use case and domain policy orchestration | `apps/api/src/<domain>/`, such as `calendar/service.ts` | UI formatting, direct provider protocol code, alternate MCP policy |
| HTTP validation/serialization and routing | `apps/api/src/routes/<domain>.ts` | SQL, long workflows, duplicated domain decisions |
| Persistence, queries, constraints, migrations | `packages/database/src`, `packages/database/migrations` | UI state or provider side effects; cross-domain policy disguised as a query helper |
| Provider transport, pagination and normalized adapter behavior | `packages/connectors/src/<provider>` or existing provider module | Tenant authorization or workspace judgment delegated to the provider |
| Typed HTTP adapter | `packages/api-client/src/features/<domain>.ts` | Independent business rules or duplicated domain schemas |
| Feature UI, view models, query hooks and interaction | `apps/web/src/features/<domain>` or `apps/mobile/src/features/<domain>`, according to the route owner | Direct provider/SQL access or server authority inferred from local state |
| Reusable presentational primitive | `apps/web/src/components/ui` (DOM) or `apps/mobile/src/components` (native) | Workspace-specific policy, network calls or a kitchen-sink component with domain switches |
| Stateless tool adapter | `apps/mcp/src/tools/<domain>.ts` | Durable orchestration or copies of API authorization/business logic |
| Platform capability | `apps/desktop` behind its established bridge | A second domain implementation |
| Dependency wiring and registration | Existing app/API/MCP composition roots | Business decisions, feature-specific SQL or new cross-domain controllers |
| Development verification and delivery tooling | Existing `.codex`, `.github`, `scripts`, or owning skill scripts | Runtime product expertise, a parallel task tracker or duplicate acceptance logic |

Use the existing module shape when it satisfies the contract. The root of `apps/api/src` holds only
what every area shares: the composition root, configuration, errors, security and request helpers. A
file inside an area's folder does not repeat the area in its name. A package file does not need to
become a folder for ceremony; split when responsibilities, ownership or independent change paths
require it. Reference locations are a routing guide, not a claim that every existing file conforms.
Tests belong beside the owning implementation where established; cross-boundary integration and
E2E cases stay in `integration` and `e2e` respectively.

## Renderer ownership and UI composition

Start a browser change with the exact path, query string and host. Look up the local route body,
Vite release behavior and fallback in the [Expo route matrix](expo-web-migration.md#browser-route-and-release-matrix).
For example, local Expo owns Calendar day view while bare Calendar uses the web screen. Follow
the guard to the owning feature and exercise the URL on each affected renderer.

Organize by feature. Use these levels to assign responsibility within a feature or a design system.
Name files after their purpose and introduce directories as the feature grows.

| Level | Responsibility | Example |
| --- | --- | --- |
| Primitive (atom) | One control or visual element owns its semantics, tokens and interaction states. | A button handles focus, disabled state and activation. |
| Reusable composition (molecule) | Combine primitives into a repeatable interaction with content slots or callbacks. | A responsive dialog owns dismissal and focus restoration. Its caller supplies the action. |
| Feature component | Present workspace-specific data and coordinate the user's interaction through feature hooks and the typed client. | Finance Inbox presents a case and requests a decision. The API checks authority. |
| Screen or shell | A screen composes a route body. The shell owns session gates, navigation and renderer selection. | The browser shell mounts the selected Finance screen inside the shared frame. |

Share host-independent rules when their behavior agrees. DOM and native components each own
their platform's focus, accessibility and interaction. The web shadcn kit in
`apps/web/src/components/ui` renders DOM.

## Dependency direction

Production domain modules own contracts and pure rules. They may import other domain modules and
pure libraries. Keep app code, persistence, provider adapters and platform APIs outside that boundary,
including type-only dependencies. Pass data or a domain-owned contract into the rule.
Web, mobile and MCP use the typed client for authenticated operations. Cross-package consumers
import declared exports. During the migration the Expo host uses the web package's
`./expo-host`, `./dashboard-ui` and `./message-markdown` interfaces.

Run `pnpm lint:domain` for the automated production-domain import check. It resolves literal
imports and re-exports with the domain TypeScript configuration, including type-only imports.
Production modules may use other production files under `packages/domain/src` and the reviewed
libraries `zod`, `libphonenumber-js` and `tldts`. Review the library's dependencies and runtime requirements
before extending the allowlist. Test files may use fixtures and test infrastructure.

`pnpm lint:imports` includes the domain check and scans the production `src/` trees in web, mobile and
MCP, plus their package-level `types/` declarations. Build scripts and configuration are outside this scan. Import shared workspace code through a declared dependency and its package exports. Mobile
can consume the web host through its published bridge exports. Keep product endpoint definitions
in the typed API client. Native transports may supply credentials, replay metadata and delivery
mechanics. The mobile session transport inspects paths for response-size limits and the web dev
preview matches paths to fixtures. These two files are exceptions to the endpoint literal check.
Reviewers still trace computed URLs and transport behavior; static import and literal checks cover
only what is visible in source.

## Where shared utilities belong

First search the domain owner and current shared helpers. Reuse an existing operation when its
semantics, error behavior, authorization and lifecycle match. If several callers encode the same
rule, place that rule under its actual owner and update its consumers together. Similar syntax is
not proof of shared semantics: Mail and Calendar can legitimately have different freshness rules.

Keep a helper local until it represents a real shared responsibility. Presentation-only mechanics
can use the existing web shared owner (for example `apps/web/src/lib/utils.ts`); pure cross-surface
domain logic belongs in the domain package; transport mechanics belong beside their adapter.
Do not create a global `utils`/`common` dumping ground or import application internals into a shared
package. Shared utilities need named inputs/results, documented invariants when non-obvious, and
focused tests. Avoid introducing a new package when an existing owner can hold the abstraction.

Before promoting a module into a package, identify a distinct responsibility, actual consumers,
and a public contract that can be tested independently. Keep the module with its current owner
when that owner already serves the callers.

| Shared operation | Placement decision |
| --- | --- |
| [Goal and motive serialization](../../apps/api/src/goals/serializers.ts) | Goals and Finance Status read the same database row shapes and expose the same fields. The API owns that mapping. |
| [Final day of an ISO month](../../packages/domain/src/time.ts) | UTC calendar arithmetic applies across workspaces and has no storage or rendering dependency. |
| [Decimal-to-cents conversion](../../apps/api/src/finance/amounts.ts) | Three Finance writers share forward rounding. Reverse conversions retain their caller-specific rounding behavior. |

## SOLID as review questions

| Principle | nohmi decision rule |
| --- | --- |
| Single responsibility | Separate changes driven by different domain owners or lifecycle responsibilities. A module may contain several functions serving one responsibility. |
| Open/closed | Extend through established typed provider/feature registries when a real variation exists. Do not modify unrelated domain policy or invent a plugin framework for one case. |
| Substitutability | Adapters sharing a contract preserve its authorization, error, retry, provenance and result semantics. A fake should not silently supply stronger guarantees than the real provider. |
| Interface segregation | Inject the operations a consumer actually needs; avoid requiring an entire service/container merely to read one capability. |
| Dependency inversion | Domain use cases depend on explicit capabilities, composed at the boundary. Do not couple pure rules to SDK/HTTP/global runtime details. Plain TypeScript functions and structural types are valid abstractions. |

Reviewers must identify the actual responsibility, consumer, invariant and consequence. Acronyms,
class counts, inheritance, universal factories and zero textual duplication are not acceptance
criteria. When consolidating code, verify each consumer rather than assuming a shared helper fixes
all callers. Keep policy checks on the authoritative path after extraction.

## Required structure review

For a material change, answer in the existing review record:

1. Which domain owns the decision, and which modules merely adapt it?
2. Is there an existing operation or invariant being duplicated? Why reuse or keep separate?
3. Which consumers and failure paths depend on this contract?
4. Are inputs, outputs, side effects, transaction/recovery boundaries and authority explicit?
5. What focused test would fail if the shared behavior or boundary were broken?

A negative answer tied to a required standard blocks acceptance. A preferred layout without a
concrete violated contract remains advisory. Research rationale is in [standards research](standards-research.md).
