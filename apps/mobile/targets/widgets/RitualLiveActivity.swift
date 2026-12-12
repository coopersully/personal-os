import ActivityKit
import SwiftUI
import WidgetKit

// The due ritual as a Live Activity: a resting reminder on the Lock Screen and
// in the Dynamic Island, never a takeover. It names the ritual and its steps, nothing more: no
// streaks, no missed-day counts, no countdown. Tapping it opens Today on the ritual. The app
// starts, updates and ends it (modules/ritual-activity) when the ritual is done, skipped or over.

private let todayAccent = Color.primary

struct RitualLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: RitualActivityAttributes.self) { context in
      RitualActivityLockView(attributes: context.attributes, state: context.state, stale: context.isStale)
        .activityBackgroundTint(nil)
        .widgetURL(ritualActivityURL)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Image(systemName: icon(context.attributes.phase)).foregroundStyle(todayAccent)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(RitualActivityText.line(title: context.attributes.title, stepCount: context.state.stepCount))
            .font(.subheadline.weight(.semibold)).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text("Open nohmi when you're ready.").font(.caption).foregroundStyle(.secondary)
        }
      } compactLeading: {
        Image(systemName: icon(context.attributes.phase))
      } compactTrailing: {
        Text("\(context.state.stepCount)").monospacedDigit()
          .accessibilityLabel(
            RitualActivityText.line(title: context.attributes.title, stepCount: context.state.stepCount))
      } minimal: {
        Image(systemName: icon(context.attributes.phase))
      }
      .widgetURL(ritualActivityURL)
    }
  }
}

private func icon(_ phase: String) -> String { phase == "evening" ? "moon" : "sun.max" }

struct RitualActivityLockView: View {
  let attributes: RitualActivityAttributes
  let state: RitualActivityAttributes.ContentState
  let stale: Bool
  var body: some View {
    HStack(spacing: 10) {
      Image(systemName: icon(attributes.phase)).font(.title3).foregroundStyle(todayAccent)
      VStack(alignment: .leading, spacing: 2) {
        Text(RitualActivityText.line(title: attributes.title, stepCount: state.stepCount))
          .font(.headline).lineLimit(1)
        // After the ritual's window it stays quiet until the app ends it: no "missed" wording.
        Text(stale ? "Whenever you're ready." : "Tap to start in nohmi.")
          .font(.caption).foregroundStyle(.secondary)
      }
      Spacer(minLength: 0)
    }
    .padding(14)
  }
}
