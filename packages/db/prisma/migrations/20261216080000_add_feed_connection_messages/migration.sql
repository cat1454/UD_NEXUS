-- CreateTable
CREATE TABLE "feed_connection_messages" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purge_after" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "feed_connection_messages_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "idx_feed_conn_msg_time" ON "feed_connection_messages"("connection_id", "created_at");
-- CreateIndex
CREATE INDEX "idx_feed_conn_msg_purge" ON "feed_connection_messages"("purge_after");
-- AddForeignKey
ALTER TABLE "feed_connection_messages" ADD CONSTRAINT "feed_connection_messages_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "feed_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "feed_connection_messages" ADD CONSTRAINT "feed_connection_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domain constraint (db.json: feed_connection_messages.body <= 1000 ký tự)
ALTER TABLE feed_connection_messages ADD CHECK (char_length(body) BETWEEN 1 AND 1000);
