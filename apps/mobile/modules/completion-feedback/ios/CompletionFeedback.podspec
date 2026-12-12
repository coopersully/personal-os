Pod::Spec.new do |s|
  s.name = 'CompletionFeedback'
  s.version = '1.0.0'
  s.summary = 'The small sound nohmi plays when a checklist item is checked'
  s.homepage = 'https://github.com/coopersully/personal-os'
  s.license = 'AGPL-3.0-only'
  s.author = 'nohmi'
  s.platform = :ios, '16.4'
  s.source = { :git => 'https://github.com/coopersully/personal-os.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
