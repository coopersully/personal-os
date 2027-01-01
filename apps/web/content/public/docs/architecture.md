# Architecture

nohmi is one API with several thin clients. People and agents go through the same door, so they see the same records and follow the same rules.

::diagram layers

## The rules that shape it

1. **The API is the product.** Every read and change goes through it. No client talks to a mail, calendar or bank provider directly.
2. **A workspace owns its records.** Tasks decides what a task is. Other parts point to it and never keep their own copy.
3. **Today and memory don’t own work.** They read across workspaces, so they can’t disagree with them.
4. **No model inside.** nohmi stores, checks, calculates and applies. Reasoning happens in the app you connect.
5. **Missing is not zero.** A source that couldn’t be read is reported as missing, in the API as well as on screen.

## The parts

| Part | What it does | Built with |
| --- | --- | --- |
| `apps/api` | The product boundary: sign-in, rules, records, sync | Hono, Zod, OpenAPI |
| `apps/mcp` | Offers the API to agents as tools. Holds no rules of its own | MCP TypeScript SDK |
| `apps/mobile` | The interface on iPhone, the web and the Mac | Expo, React Native, TanStack Query |
| `apps/desktop` | The Mac shell: menu bar, widgets, notifications, updates | Tauri 2, Swift |
| `apps/web` | This site | React, rendered to static HTML |
| `packages/domain` | Shared types and validation | TypeScript, Zod |
| `packages/database` | Schema and migrations | PostgreSQL, Drizzle |
| `packages/connectors` | Gmail, Google Calendar, iCloud, IMAP, Plaid and others | TypeScript |
| `packages/api-client` | The typed client every interface uses | TypeScript |

## The path of a change

::diagram change

1. A client sends the change. When it creates something it also sends an id it chose, so sending it again returns the first result instead of doing it twice.
2. The API checks who is asking, what they may do, and that the input is valid.
3. The workspace applies its own rules. If the record changed since the client read it, the change is refused with the newer version.
4. The record and its audit entry are saved.
5. If a provider has to know, such as Gmail for an archive, that step is queued and its result is recorded. An unclear result is shown as unclear, and is not blindly retried.

## Syncing with providers

Providers push changes where they can and are checked on a schedule where they can’t. Each connection keeps its own cursor, so a break resumes where it stopped. What a provider sends is matched to its original by the provider’s own id, so importing twice doesn’t create doubles.

## Scheduled agents

nohmi does not run agents. Claude, Codex or another app owns the schedule and runs the model. nohmi hands out the instructions, and keeps each run’s start, end, outcome and questions.

## How it is tested

Rules are covered by unit tests, the API by integration tests against a real PostgreSQL, and the interface by browser tests on phone and desktop sizes. Coverage is enforced at 95% of lines and 94% of branches.

## Read the source

The repository has the [architecture decisions](https://github.com/coopersully/personal-os/tree/main/docs/architecture) behind this page, with the reasons for each.
