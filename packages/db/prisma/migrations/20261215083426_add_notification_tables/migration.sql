-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "outbox_event_id" UUID,
    "event_type" VARCHAR(40) NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "body" TEXT,
    "link_path" VARCHAR(255),
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "event_group" VARCHAR(20) NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","event_group","channel")
);

-- CreateIndex
CREATE INDEX "idx_notifications_user_channel_created" ON "notifications"("user_id", "channel", "created_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "idx_notifications_unread" ON "notifications"("user_id", "created_at" DESC) WHERE ((read_at IS NULL) AND ((channel)::text = 'IN_APP'::text));

-- CreateIndex
CREATE UNIQUE INDEX "ux_notifications_outbox_user_channel" ON "notifications"("outbox_event_id", "user_id", "channel");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_outbox_event_id_fkey" FOREIGN KEY ("outbox_event_id") REFERENCES "outbox_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Viết tay: CHECK theo Tab 3 (T-044, U12, N12); giá trị VIẾT_HOA dùng VARCHAR thay enum.
ALTER TABLE "notifications"
    ADD CONSTRAINT "notifications_channel_check"
        CHECK ("channel" IN ('IN_APP', 'EMAIL', 'WEB_PUSH', 'ZALO'));

ALTER TABLE "notification_preferences"
    ADD CONSTRAINT "notification_preferences_event_group_check"
        CHECK ("event_group" IN ('DROP_REMINDER', 'REVEAL_ACCEPTED', 'DEADLINE', 'RESULTS', 'ROLE_EVENTS')),
    ADD CONSTRAINT "notification_preferences_channel_check"
        CHECK ("channel" IN ('IN_APP', 'EMAIL', 'WEB_PUSH', 'ZALO'));
