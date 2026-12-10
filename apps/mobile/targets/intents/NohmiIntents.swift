import AppIntents

// The iPhone App Intents extension. iOS runs Mail's Focus filter here when a Focus turns on or off
// while nohmi isn't running, so the widgets' account choice still follows the Focus. The app
// keeps its own copy of the filter for when it is running, and keeps the Siri phrases, which an
// extension cannot register.
@main
struct NohmiIntents: AppIntentsExtension {}
