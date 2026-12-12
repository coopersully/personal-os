Pod::Spec.new do |s|
  s.name = 'ReminderImport'
  s.version = '1.0.0'
  s.summary = 'One-time Apple Reminders import for nohmi'
  s.homepage = 'https://github.com/coopersully/personal-os'
  s.license = 'AGPL-3.0-only'
  s.author = 'nohmi'
  s.platform = :ios, '16.4'
  s.source = { :git => 'https://github.com/coopersully/personal-os.git' }
  s.static_framework = true
  s.frameworks = "EventKit"
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
