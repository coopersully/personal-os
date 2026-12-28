CREATE INDEX "calendar_agent_events_mail_thread_idx" ON "calendar_agent_events" USING btree ("mail_thread_id");--> statement-breakpoint
CREATE INDEX "calendar_agent_events_mail_message_idx" ON "calendar_agent_events" USING btree ("mail_message_id");--> statement-breakpoint
CREATE INDEX "desktop_mail_activity_thread_idx" ON "desktop_mail_activity" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "finance_transactions_merchant_only_idx" ON "finance_transactions" USING btree ("merchant_id");--> statement-breakpoint
CREATE INDEX "finance_transactions_category_idx" ON "finance_transactions" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "mail_calendar_commitment_intakes_thread_idx" ON "mail_calendar_commitment_intakes" USING btree ("source_thread_id");--> statement-breakpoint
CREATE INDEX "mail_calendar_commitment_intakes_message_idx" ON "mail_calendar_commitment_intakes" USING btree ("source_message_id");--> statement-breakpoint
CREATE INDEX "mail_drafts_thread_idx" ON "mail_drafts" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "mail_handled_actions_thread_idx" ON "mail_handled_actions" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "mail_stewardship_questions_thread_idx" ON "mail_stewardship_questions" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "managed_mail_notices_thread_idx" ON "managed_mail_notices" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "tasks_agent_items_mail_thread_idx" ON "tasks_agent_items" USING btree ("mail_thread_id");--> statement-breakpoint
CREATE INDEX "tasks_agent_items_mail_message_idx" ON "tasks_agent_items" USING btree ("mail_message_id");