import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

// The due ritual as a Live Activity: the same sky, sun and step the opened ritual shows, on the Lock
// Screen and in the Dynamic Island. It says what is left and ticks a step in place, and every other
// kind of step opens nohmi. Never a takeover: no streaks, missed-day counts or countdown. The app
// starts, updates and ends it (modules/ritual-activity); the wording and order are in
// RitualActivityModel, and the tick is RitualTickIntent.

struct RitualLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: RitualActivityAttributes.self) { context in
      RitualActivityLockView(attributes: context.attributes, state: context.state, stale: context.isStale)
        .activityBackgroundTint(RitualSky(context.attributes.phase).bottom)
        .activitySystemActionForegroundColor(RitualSky(context.attributes.phase).ink)
        .widgetURL(ritualActivityURL)
    } dynamicIsland: { context in
      let sky = RitualSky.island
      let icon = context.attributes.phase == "evening" ? "moon.fill" : "sun.max.fill"
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Label(context.attributes.title, systemImage: icon)
            .font(.system(size: 14, weight: .semibold)).foregroundStyle(sky.orb).lineLimit(1)
            .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          if !context.state.finished {
            Text(RitualActivityText.count(context.state))
              .font(.system(size: 14, weight: .semibold)).monospacedDigit()
              .foregroundStyle(sky.secondary).padding(.trailing, 4)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          RitualActivityStepRow(
            attributes: context.attributes, state: context.state, stale: context.isStale, sky: sky,
            showsLabel: false
          )
          .padding(.horizontal, 4)
        }
      } compactLeading: {
        Image(systemName: icon).foregroundStyle(sky.orb)
      } compactTrailing: {
        Group {
          if context.state.finished {
            Image(systemName: "checkmark").foregroundStyle(sky.orb)
          } else {
            Text("\(context.state.done)/\(context.state.total)").monospacedDigit()
          }
        }
        .font(.system(size: 15, weight: .semibold))
        .accessibilityLabel(
          RitualActivityText.label(title: context.attributes.title, state: context.state))
      } minimal: {
        Image(systemName: context.state.finished ? "checkmark" : icon).foregroundStyle(sky.orb)
      }
      .keylineTint(sky.orb)
      .widgetURL(ritualActivityURL)
    }
  }
}

/// The dawn and night palettes of the opened ritual (ritual-palette.ts), and orange on black for
/// the Dynamic Island.
private struct RitualSky {
  var top: Color
  var bottom: Color
  var ink: Color
  var secondary: Color
  var track: Color
  var ahead: Color
  var orb: Color
  var button: Color
  var onButton: Color

  init(_ phase: String) { self = phase == "evening" ? Self.night : Self.dawn }
  private init(
    top: UInt32, bottom: UInt32, ink: UInt32, secondary: UInt32, track: Double, orb: UInt32,
    button: UInt32, onButton: UInt32
  ) {
    self.top = Color(hex: top)
    self.bottom = Color(hex: bottom)
    self.ink = Color(hex: ink)
    self.secondary = Color(hex: secondary)
    self.track = Color(hex: ink).opacity(track)
    self.ahead = Color(hex: ink).opacity(0.42)
    self.orb = Color(hex: orb)
    self.button = Color(hex: button)
    self.onButton = Color(hex: onButton)
  }
  static let dawn = RitualSky(
    top: 0xADABE6, bottom: 0xFEDAB5, ink: 0x202024, secondary: 0x393C49, track: 0.2, orb: 0xFF8A2B,
    button: 0x202024, onButton: 0xFFFFFF)
  static let night = RitualSky(
    top: 0x142141, bottom: 0x31416E, ink: 0xF8F8FC, secondary: 0xD0D6E8, track: 0.24, orb: 0xFFE9B0,
    button: 0xF8F8FC, onButton: 0x142141)
  static let island = RitualSky(
    top: 0x000000, bottom: 0x000000, ink: 0xFFFFFF, secondary: 0xC3C6D2, track: 0.26, orb: 0xFFA047,
    button: 0xFFA047, onButton: 0x000000)
}

extension Color {
  fileprivate init(hex: UInt32) {
    self.init(
      red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255)
  }
}

private struct RitualActivityLockView: View {
  let attributes: RitualActivityAttributes
  let state: RitualActivityAttributes.ContentState
  let stale: Bool
  var body: some View {
    let sky = RitualSky(attributes.phase)
    VStack(alignment: .leading, spacing: 4) {
      if !state.finished {
        RitualActivityArcView(total: state.total, done: state.done, sky: sky).frame(height: 40)
      }
      RitualActivityStepRow(
        attributes: attributes, state: state, stale: stale, sky: sky, showsLabel: true)
    }
    .padding(.horizontal, 16)
    .padding(.top, state.finished ? 16 : 12)
    .padding(.bottom, 14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(LinearGradient(colors: [sky.top, sky.bottom], startPoint: .top, endPoint: .bottom))
  }
}

/// A dot per step on the sun's path, solid once done, with the sun or moon at the current one.
private struct RitualActivityArcView: View {
  let total: Int
  let done: Int
  let sky: RitualSky
  var body: some View {
    GeometryReader { proxy in
      let arc = RitualActivityArc(size: proxy.size)
      let points = arc.points(total)
      ZStack(alignment: .topLeading) {
        Path { path in
          path.move(to: arc.start)
          path.addQuadCurve(to: arc.end, control: arc.control)
        }
        .stroke(sky.track, lineWidth: 2)
        ForEach(points.indices, id: \.self) { index in
          if index != done {
            Circle().fill(index < done ? sky.ink : sky.ahead).frame(width: 8, height: 8)
              .position(points[index])
          }
        }
        if points.indices.contains(done) {
          Circle().fill(sky.orb).frame(width: 24, height: 24)
            .background(Circle().fill(sky.orb.opacity(0.26)).frame(width: 35, height: 35))
            .position(points[done])
        }
      }
    }
    .accessibilityHidden(true)
  }
}

/// What to do now, what comes after, and the one button. Sizes are fixed: a Live Activity is at
/// most 160 points tall and cuts off whatever grows past it.
private struct RitualActivityStepRow: View {
  let attributes: RitualActivityAttributes
  let state: RitualActivityAttributes.ContentState
  let stale: Bool
  let sky: RitualSky
  let showsLabel: Bool
  var body: some View {
    HStack(alignment: .bottom, spacing: 12) {
      VStack(alignment: .leading, spacing: 0) {
        if showsLabel && !state.finished {
          Text(RitualActivityText.label(title: attributes.title, state: state))
            .font(.system(size: 14, weight: .medium)).monospacedDigit()
            .foregroundStyle(sky.secondary).lineLimit(1)
        }
        // A long name takes a second, smaller line, which still fits the 160 points.
        ViewThatFits(in: .horizontal) {
          Text(headline).font(.system(size: 23, weight: .bold)).tracking(-0.4).lineLimit(1)
          Text(headline).font(.system(size: 19, weight: .bold)).tracking(-0.3).lineLimit(2)
        }
        .foregroundStyle(sky.ink)
        ViewThatFits(in: .horizontal) {
          ForEach(RitualActivityText.details(state, stale: stale), id: \.self) { line in
            Text(line).font(.system(size: 14, weight: .medium)).lineLimit(1)
          }
        }
        .foregroundStyle(sky.secondary)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
      if !state.finished { button }
    }
  }

  private var headline: String {
    RitualActivityText.headline(title: attributes.title, state: state)
  }

  @ViewBuilder private var button: some View {
    if let action = RitualActivityText.action(state, stale: stale) {
      // Not a control of its own: a tap anywhere on the activity opens the ritual.
      Text(action).font(.system(size: 16, weight: .semibold)).foregroundStyle(sky.onButton)
        .padding(.horizontal, 20).frame(height: 44)
        .background(Capsule().fill(sky.button))
        // As tall as the check, so the activity keeps its height from step to step.
        .frame(height: 54)
        .accessibilityHint("Opens nohmi")
    } else if let step = state.next.first {
      Button(intent: RitualTickIntent(ritualId: attributes.ritualId, stepId: step.id)) {
        Image(systemName: "checkmark").font(.system(size: 22, weight: .bold))
          .foregroundStyle(sky.onButton)
          .frame(width: 54, height: 54)
          .background(Circle().fill(sky.button))
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Mark \(step.name) done")
    }
  }
}
