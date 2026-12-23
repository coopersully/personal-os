import AppIntents
import Foundation
import SwiftUI

// Finances' Siri phrases and Shortcuts actions, built into the app (plugins/with-app-shortcuts.cjs).
// Finances may register at most two App Shortcuts, "Am I okay?" and "Can I afford this?"; the rest
// are plain actions with no phrase. Every one only reads: none moves money or changes a budget.
// A locked iPhone hears the verdict only unless "Show amounts when locked" is on.

/// "Am I okay?" and "How much do I have left?": one answer covers both.
struct AmIOkayIntent: AppIntent {
  static var title: LocalizedStringResource = "Am I okay?"
  static var description = IntentDescription(
    "Hear whether you're okay until payday and how much is left to spend.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ProvidesDialog & ShowsSnippetView {
    do {
      let spoken = try await FinanceGlanceLoader.spoken()
      return .result(dialog: "\(spoken.okay)", view: AnyView(FinanceSnippet(spoken: spoken)))
    } catch {
      return .result(dialog: "\(FinanceSpoken.failure(error))", view: AnyView(EmptyView()))
    }
  }
}

/// "Can I afford this?": Siri asks for the price, then says what is left afterwards.
struct CanIAffordIntent: AppIntent {
  static var title: LocalizedStringResource = "Can I afford this?"
  static var description = IntentDescription(
    "Say a price and hear what it would leave you until payday.")
  static var openAppWhenRun = false

  @Parameter(title: "Price", requestValueDialog: "How much is it?")
  var price: IntentCurrencyAmount

  static var parameterSummary: some ParameterSummary { Summary("Can I afford \(\.$price)?") }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard let cents = FinancePrice.cents(price.amount) else {
      return .result(dialog: "I can't check that price.")
    }
    do {
      let spoken = try await FinanceGlanceLoader.spoken()
      return .result(dialog: "\(spoken.afford(cents: cents, currencyCode: price.currencyCode))")
    } catch {
      return .result(dialog: "\(FinanceSpoken.failure(error))")
    }
  }
}

/// The card under Siri's answer: the verdict and its one line, or the verdict alone when locked.
struct FinanceSnippet: View {
  let spoken: FinanceSpoken
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(spoken.glance.state.headline).font(.title2.weight(.bold))
      if !spoken.hidesAmounts,
        let line = FinanceGlanceText.line(
          spoken.glance, now: spoken.now, timeZone: spoken.timeZone)
      {
        Text(line).foregroundStyle(.secondary)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding()
  }
}

// MARK: - Shortcuts actions (no phrases; found in the Shortcuts app)

/// A flexible budget category on the glance.
struct FinanceCategoryEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Budget category"
  static var defaultQuery = FinanceCategoryQuery()
  var id: String
  var name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct FinanceCategoryQuery: EntityStringQuery {
  func suggestedEntities() async throws -> [FinanceCategoryEntity] {
    try await FinanceGlanceLoader.load().glance.categories.map {
      FinanceCategoryEntity(id: $0.categoryId, name: $0.name)
    }
  }
  func entities(for identifiers: [String]) async throws -> [FinanceCategoryEntity] {
    try await suggestedEntities().filter { identifiers.contains($0.id) }
  }
  func entities(matching string: String) async throws -> [FinanceCategoryEntity] {
    try await suggestedEntities().filter { $0.name.localizedCaseInsensitiveContains(string) }
  }
}

struct GetCategoryLeftIntent: AppIntent {
  static var title: LocalizedStringResource = "Get what's left in a category"
  static var description = IntentDescription(
    "How much is left this month in one of your flexible budget categories.")
  static var openAppWhenRun = false
  @Parameter(title: "Category", requestValueDialog: "Which category?")
  var category: FinanceCategoryEntity

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let answer = try await financeAnswer { spoken in
      guard let row = spoken.glance.categories.first(where: { $0.categoryId == category.id }) else {
        return "\(category.name) isn't in your widget categories this month."
      }
      return spoken.left(for: row)
    }
    return .result(value: answer, dialog: "\(answer)")
  }
}

struct GetNextBillIntent: AppIntent {
  static var title: LocalizedStringResource = "Get next bill"
  static var description = IntentDescription(
    "Your next bill, when it's due and whether it's covered before payday.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let answer = try await financeAnswer(\.nextBill)
    return .result(value: answer, dialog: "\(answer)")
  }
}

struct GetNextPaydayIntent: AppIntent {
  static var title: LocalizedStringResource = "Get next payday"
  static var description = IntentDescription("The payday your left to spend runs to.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let answer = try await financeAnswer(\.payday)
    return .result(value: answer, dialog: "\(answer)")
  }
}

struct GetMoneyGoalIntent: AppIntent {
  static var title: LocalizedStringResource = "Get savings goal progress"
  static var description = IntentDescription("How much you've saved toward your top money goal.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let answer = try await financeAnswer(\.goal)
    return .result(value: answer, dialog: "\(answer)")
  }
}

struct GetFinanceQuestionsIntent: AppIntent {
  static var title: LocalizedStringResource = "Get Finances questions"
  static var description = IntentDescription("How many Finances questions are waiting for you.")
  static var openAppWhenRun = false

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let answer = try await financeAnswer(\.questions)
    return .result(value: answer, dialog: "\(answer)")
  }
}

/// An action's answer. A failed read throws, so a later step in a shortcut never uses it as one.
private func financeAnswer(_ say: (FinanceSpoken) -> String) async throws -> String {
  let spoken: FinanceSpoken
  do {
    spoken = try await FinanceGlanceLoader.spoken()
  } catch {
    throw NativeError.message(FinanceSpoken.failure(error))
  }
  return say(spoken)
}
