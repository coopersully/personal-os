# Mobile app bar without Liquid Glass: issue notes, December 10, 2026

Kept here while the Nohmi Linear workspace is at the free-plan issue limit. When the limit lifts,
file this in the Nohmi project and link its PR.

## To file

### Workspace page bar sits on the page, not in glass

- **Delivers:** the shared `WorkspaceDock` replaces the iPhone's native Liquid Glass tab bar and
  the glass capsule dock on web and Android. Icons sit on the page with no capsule, border or
  selection pill; behind them the page color fades out going up over a blur of the content that
  scrolls underneath (`PageBarBackdrop`). Finance's Assistant unread count moves onto the dock.
- **Requested by:** Cooper, December 10, 2026, in the project thread "Redesign the mobile app bar".
- **Design:** the iPhone screens artifact "Finances on iPhone: audit and redesign" was updated first.
- **Verified:** mobile unit tests, type check and lint; a browser render of the real dock in light
  and dark. Not yet seen on an iPhone build: it adds `expo-blur`, `expo-linear-gradient` and
  `@react-native-masked-view/masked-view`, so the app needs a new native build.
- **Not done:** the "Ask anything" field in Cooper's screenshot is not in any pushed branch, so this
  change restyles the workspace bar only; the field should adopt `PageBarBackdrop` where it lands.
