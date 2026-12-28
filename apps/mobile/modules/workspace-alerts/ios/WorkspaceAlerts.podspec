Pod::Spec.new do |s|
  s.name = 'WorkspaceAlerts'
  s.version = '1.0.0'
  s.summary = 'Workspace icons on the notifications nohmi schedules on the iPhone'
  s.homepage = 'https://github.com/coopersully/personal-os'
  s.license = 'AGPL-3.0-only'
  s.author = 'nohmi'
  s.platform = :ios, '16.4'
  s.source = { :git => 'https://github.com/coopersully/personal-os.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Intents', 'UserNotifications'
  # WorkspaceAlert.swift and the picture are symlinks to the notification extension's copies, which
  # dresses pushes the same way. Only Tasks schedules notifications on the iPhone.
  s.source_files = '*.swift'
  s.resources = '*.png'
end
