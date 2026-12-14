# Expo Undo, Today and Agent Chat

## December 11, 2026 · In progress

Cooper requested Markdown-only tracking for this work. Record progress, blockers and acceptance
here. The scope below comes from the branch and working tree. The original handoff was unavailable.

Branch `cooper/expo-undo-today-chat` is at `1efdb125`, 96 commits behind the local
`origin/main` snapshot at `409f1dad`. Before this note, Git reported 243 modified paths and
98 untracked entries, including directories. These counts include work already merged upstream.

| Area | Evidence | Next check |
| --- | --- | --- |
| Expo Undo | Local `action-toast.tsx` and `undo-feedback.ts` implement shared feedback. See [feedback requirements](../design/feedback.md#undo-in-the-expo-app). | Check ten-second expiry, single use, revision and session guards, partial batches and Undo after closing an editor. |
| Today and Agent Chat | Local Today changes add chat access and space for a floating button. The channel module and phone-free migration match the versions merged in #435. | Compare the chat entry point with the newer Today layout in #515. Verify setup routing and access to the last card. |
| Workspace tour | The local tour component matches #438. Its local test lacks the animation coverage in that merge. | Preserve upstream coverage when isolating remaining changes. |

## Verification

- [x] `git diff --check` passed for tracked changes.
- [x] Root Vitest run passed 60 tests across native controls (16), Today (26), manager conversation
  (17) and workspace tour (1). Expo glass effect emitted source map warnings.
- [ ] Separate remaining changes from merged work before integrating. Preserve the original working tree.
- [ ] Verify reversible actions across workspaces and run the full repository checks on the integrated candidate.

The focused results apply only to this checkout. No merge or release has been performed.

- [x] Opened the installed macOS app at `/Applications/nohmi.app`, raised its window and verified that Today loaded with workspace navigation. This did not verify a build of the local branch.

## December 12, 2026 · Local desktop build

- [x] Fixed missing safe-area and theme mocks in the route tests and the missing Platform mock
  in the account tests. The full mobile rerun passed all 2,177 tests in 139 files.
  Biome passed on both test files and `git diff --check` passed.
- [x] Exported Expo and packaged the unsigned debug app at
  `apps/desktop/src-tauri/target/debug/bundle/macos/nohmi demo.app`. The development server could
  not create its IPC socket. The build used a temporary writable Clang cache and SwiftPM's native
  build system with its nested sandbox disabled for the local Swift package. No build settings
  were changed in the repository.
- [x] Opened that exact bundle and raised its window. The account reconnect screen rendered.
  Retrying showed a failure toast. The installed app and its server settings were left unchanged.
- [ ] Verify signed-in Today, Agent Chat and Undo against the worktree API. Docker socket access
  was denied on both status checks, so API availability remains unknown. Full repository
  verification is still pending.
