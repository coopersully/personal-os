Pod::Spec.new do |s|
  s.name = 'RitualActivity'
  s.version = '1.0.0'
  s.summary = 'The due ritual as a Live Activity for nohmi'
  s.homepage = 'https://github.com/coopersully/personal-os'
  s.license = 'AGPL-3.0-only'
  s.author = 'nohmi'
  s.platform = :ios, '16.4'
  s.source = { :git => 'https://github.com/coopersully/personal-os.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'ActivityKit'
  # RitualActivityModel.swift and RitualActivityAttributes+ActivityKit.swift are symlinks to the
  # widget target's copies, so the app and the widget share one attributes type.
  s.source_files = '*.swift'
end
