# Native work coordination

This module coordinates native work; it does not create a second question/answer ledger or run an
agent. Registration is explicit by domain and finite kind. An adapter must inspect its owner-bound
native revision, recheck its domain authority, acquire its existing admission lock, and validate every
disposition against native receipts or a domain reason. Claims never authorize native effects.

Lock order is existing owner/domain admission, mutation-key serialization, coordination row, then
native record locks. Native commit callers already holding admission call `assertWorkFence` in their
own transaction before the effect. They retain all execute, approval, host and consent checks.
Manual writers continue using native revisions; a changed revision invalidates a claim. Native receipt
reconciliation precedes any retry: uncertain native work cannot be claimed for another submission.

Claims expire after five minutes. Renewal requires the same actor, connection, fence, revision and
live grant. Release/disposition relinquishes the lease; fences only increase. Successful mutation
receipts persist independently of lease expiry, are actor-bound, and reject changed payloads. Replaying
an accepted operation requires current authorization and returns its original receipt, including its
original expiry; a caller must renew a still-live claim rather than treating replay as renewal.
Completed coordination results prevent another effect on that same native revision.

Integration must publish `schema-proposal.sql` through an additive migration and corresponding Drizzle
schema, export the domain contracts, install native adapters and register public API/client/MCP routes.
The proposal is not a migration. Until those seams exist this module is not an available public
capability. Proposal-backed tests establish coordination behavior, not migrated deployment acceptance.
No provider, host availability, production mutation or agent response is implied.
