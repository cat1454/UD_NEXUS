-- T-100 · saved_connection_messages: tin nhắn kênh kết nối 7 ngày (N04, QT12, D15). Phần đầu khớp DDL Prisma.

-- CreateTable
CREATE TABLE "saved_connection_messages" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "participant_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purge_after" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "saved_connection_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_saved_conn_msg_time" ON "saved_connection_messages"("connection_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_saved_conn_msg_purge" ON "saved_connection_messages"("purge_after");

-- AddForeignKey
ALTER TABLE "saved_connection_messages" ADD CONSTRAINT "saved_connection_messages_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "saved_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_connection_messages" ADD CONSTRAINT "saved_connection_messages_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "drop_participants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Viết tay: Prisma chưa biểu diễn được CHECK.
ALTER TABLE "saved_connection_messages"
    ADD CONSTRAINT "saved_connection_messages_body_check"
        CHECK (char_length("body") <= 1000);
