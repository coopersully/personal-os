import ExpoModulesCore

public final class ReminderImportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReminderImport")

    AsyncFunction("readOpen") { () async throws -> [[String: String]] in
      try await ReminderReader().read()
    }
  }
}
