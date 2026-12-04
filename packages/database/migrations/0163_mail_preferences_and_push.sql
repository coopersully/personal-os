ALTER TABLE "mail_workspace_settings"
  ADD COLUMN "swipe_left" text NOT NULL DEFAULT 'archive',
  ADD COLUMN "swipe_right" text NOT NULL DEFAULT 'unread',
  ADD COLUMN "notify_new_mail" boolean NOT NULL DEFAULT false,
  ADD COLUMN "notify_agent_reply" boolean NOT NULL DEFAULT false,
  ADD COLUMN "notify_summary" boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT "mail_workspace_settings_left_swipe_check" CHECK ("swipe_left" IN ('archive','unread','snooze','star','none')),
  ADD CONSTRAINT "mail_workspace_settings_right_swipe_check" CHECK ("swipe_right" IN ('archive','unread','snooze','star','none'));
--> statement-breakpoint
ALTER TABLE "native_push_devices" ADD COLUMN "mail_enabled" boolean NOT NULL DEFAULT false;
