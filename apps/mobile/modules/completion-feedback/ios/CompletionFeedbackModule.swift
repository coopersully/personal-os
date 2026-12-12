import AudioToolbox
import ExpoModulesCore

// A short system click. System sounds follow the ringer switch and volume,
// so a silenced phone stays silent.
public final class CompletionFeedbackModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CompletionFeedback")
    Function("play") {
      AudioServicesPlaySystemSound(1104)
    }
  }
}
