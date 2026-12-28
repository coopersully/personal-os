# Canonical OAuth token lifecycle and rotation evidence

OAuth belongs to shared Settings/Auth, not Finance. The private issuer has exactly two production
callers: authorization-code exchange and refresh. Both use one transaction and the advisory key
`JSON.stringify([userId, clientId, resource])`, followed by the owner row `FOR KEY SHARE` before
refresh/access rows or credential FK inserts. Code exchange retires the code and inserts both
tokens atomically; it creates no rotation edge. Refresh retires the old refresh, retains the old
access row `FOR SHARE`, revalidates its owner/client/audience/revocation, and inserts successor
access, successor refresh and immutable rotation evidence in one commit.

Expiry checks use the injected decision-time clock after lock waits, including after the retained
old-access lock. An expired access bearer can still have a valid refresh grant. Rejecting expired
old access would break ordinary OAuth refresh; its historical expiry is not a refresh gate.
Successor lifetimes remain one hour access and thirty days refresh, measured at actual issuance.
PKCE, resource checks, scope propagation and the public token response remain unchanged.

Client revoke uses the same audience gate and owner lock, prelocks the complete matching access
set in UUID order, revokes those access rows and retires refresh rows only through matching
owner/client/access-audience joins. It never retires another resource's refresh rows. Individual
`auth.revokeAccessToken` remains one standalone token UPDATE: if it wins before refresh's SHARE,
rotation fails; if rotation wins, revoke waits and then can revoke the ancestor alone. This does
not become family or descendant revocation. `authenticateAccessToken` updates last-used metadata;
`createAccessToken` creates manual tokens with no OAuth client, refresh token or lineage edge.
These are the complete production access/refresh writers; fixture insertion is separate test code.

Client revoke affects issued grants, not an unused already-consented five-minute authorization
code. A valid PKCE code may exchange afterward as new authorization. No revocation epoch is
claimed. 

`GET /oauth/authorize` checks the client and return address, then opens the app's own `/connect` page
with the request packed into one opaque token, so a signed-out person signs in and comes back to it.
`/v1/oauth/approval` reads the request for a verified person's session and issues the code. A person
picks Off, Read or Change per area; the code never carries a permission the app did not ask for, the
account cannot grant, or the person turned off. The app's name is its own claim, so the page always
shows the return address and gives a brand's mark only to that brand's address.

The approval names the account the page showed and is refused when another one is signed in by then.
A scope nohmi does not support goes back to the app as `invalid_scope`; an account with nothing the
app asked for goes back as `access_denied`. A person whose email is not confirmed confirms it first:
the request waits in that browser, so the tab, or the emailed link opened in the same browser, carries
on with it. A link opened in another browser confirms the email, and the first tab continues.

An authorization code names the connection its tokens belong to: a new one, or this app's earlier one
when the person keeps "Same agent as before". Then the exchange revokes the earlier connection's
tokens in the same transaction and issues new ones under its connection ID, so the agent identity and
schedules carry on. An app is recognized by its registration, or by its name together with the place
it returns to, on either address of the same connector; the person always confirms. Presenting a used
code again is refused. With the right verifier and more than a minute later, it also ends the
connection, unless a newer sign-in has replaced that one.

`PATCH /v1/agent-accounts/connections/{id}/access` lets the person set each area to Off, Read or
Change without reconnecting. It rewrites the scopes of the connection's live tokens behind the same
gates, so the app's next request and every renewal follow it. It never adds an `:execute` scope or
Today delegation, and it records who changed what. Rotation evidence keeps the scopes each renewal
had at the time.

A committed refresh whose response is lost does not end the connection. The client still holds the
token it presented, so presenting it again renews from the newest successor: that successor's refresh
is retired, and a fresh pair and rotation edge follow it in the same transaction. This works only
while no access token issued after the presented one has been used or revoked, for at most eight lost
renewals in a row, and within the presented token's own thirty days. Once any later token is used,
the presented token is a replay and is refused. When it comes back more than a minute after it was
replaced, that sign-in ends: its tokens are revoked and the person signs in again. No secret is stored or returned twice.

`/oauth/token` refuses with the RFC 6749 body (`invalid_grant`, `invalid_request` or
`unsupported_grant_type`, HTTP 400) so clients can tell an ended grant from a fault. The MCP endpoint
answers 401 only when the API refuses the credential; an API outage is 503 with `Retry-After`.

`oauth_access_token_rotations` contains safe owner/client/audience/connection/actor IDs, scope
snapshots and issuance time only. No hashes or credentials are copied. There is no historical
backfill. Composite owner FKs reject foreign endpoints; deferred NO ACTION endpoint FKs preserve
active-owner history on token deletion while allowing owner-erasure cascade. Database guards reject
updates and active-owner deletion, and validate dimensions and scope subset. Only private issue() inserts edges, using the ID
returned by its own successful fresh access INSERT in that same transaction. No exported edge
writer or caller-provided successor exists. One predecessor/successor uniqueness plus that trusted
canonical fresh issuance prevents canonical cycles; tuple xmin is not birth evidence. The API's trusted canonical writer is
still part of this integrity boundary; this is not a separate database-role authorization system.

`readOAuthActorLineage` returns only a proven ordered list of actor IDs or null, bounded to sixty-four
edges. Same connection is insufficient; missing historical edges fail closed. Scope narrowing is
allowed, expired ancestors remain evidence, and revoking an ancestor after completed rotation does
not silently revoke descendants. This reader grants no current execution authority, locks no
Finance material, and adds no Finance recovery operation. A later Finance consumer must separately
recheck its current grant, policy, proof, lease and binding under its own reviewed protocol.

Before release, run the authored real PostgreSQL two-session tests for both revoke/rotation orders,
client revoke versus issuance and audience isolation, owner erasure, rollback, immutable evidence,
one-use replay and expiry after waits. Unit success cannot prove row-lock ordering or deployment
migration behavior. No database/runtime evidence is implied by this document's existence.

Refresh preflight joins refresh→access on access ID, owner, client and configured audience before
acquiring its grant gate or retiring a refresh row. A wrong-resource refresh cannot lock a different
audience's refresh row under the wrong advisory key; final retained-access validation still repeats
the checks. Database constraints/guards protect immutable dimensions and erasure, not issuance
provenance against a compromised trusted runtime or arbitrary privileged SQL INSERT.
