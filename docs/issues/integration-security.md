# Connection security

## Account email

The email release owner is responsible for verification through production. Cooper
authorized shipping the five approved templates and checking the sender picture.
Keep the recipient, sign-in and token rules intact across HTML and plain text.

- [x] Route verification, reset, changed address, waitlist and invitation sends through
      the [shared renderer](../../apps/api/src/auth/transactional-email.ts).
- [x] Document the [email skill](../../.agents/skills/nohmi-emails/SKILL.md) and
      [offline preview](../../scripts/preview-emails.mts). Verify wording, destinations,
      expiration, privacy and accessibility. Omit recipient data in skipped-send logs.
- [x] Check the release revision and public health after deployment. Verify receipt and
      authentication with the authorized demo inbox. If receipt or action links regress,
      revert the renderer change through the protected release process.
- [x] Verify the sender artwork through the public Gravatar lookup. Confirm mailbox control
      and provider eligibility before linking a public sender profile.

The template review covered light mode, narrow dark mode, blocked images with embedded
styles stripped and enlarged text in Chromium and WebKit. All five links showed focus
outlines. Chromium axe scans reported no violations in either theme. Browser checks
cannot establish native inbox rendering or delivery. On December 29 the deployed demo recovery reached the inbox with
both message formats and passing SPF, DKIM and DMARC. The sender lookup returned the
official mark at three sizes. Each inbox decides whether to display it.

## Contact addresses

The email release owner checks the public contacts and reply path through production.

- [x] Use hello@nohmi.xyz for general questions and support@nohmi.xyz for help.
      The account sender stays the same. Direct replies to support.
- [x] Verify both aliases reach the operator’s inbox. Separate messages arrived through
      Cloudflare on December 28. Keep the forwarding destination private.
- [ ] Check all six published pages after deployment and inspect a demo message for the
      support Reply-To header. Revert through normal review if delivery regresses.
