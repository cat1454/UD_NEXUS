-- CreateTable
CREATE TABLE "saved_connection_reads" (
    "connection_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_read_at" TIMESTAMPTZ(6) NOT NULL,
    "last_read_message_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_connection_reads_pkey" PRIMARY KEY ("connection_id","user_id")
);

-- CreateTable
CREATE TABLE "feed_connection_reads" (
    "connection_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_read_at" TIMESTAMPTZ(6) NOT NULL,
    "last_read_message_id" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_connection_reads_pkey" PRIMARY KEY ("connection_id","user_id")
);

-- CreateIndex
CREATE INDEX "idx_saved_conn_reads_user" ON "saved_connection_reads"("user_id");

-- CreateIndex
CREATE INDEX "idx_feed_conn_reads_user" ON "feed_connection_reads"("user_id");

-- AddForeignKey
ALTER TABLE "saved_connection_reads" ADD CONSTRAINT "saved_connection_reads_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "saved_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_connection_reads" ADD CONSTRAINT "saved_connection_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connection_reads" ADD CONSTRAINT "feed_connection_reads_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "feed_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connection_reads" ADD CONSTRAINT "feed_connection_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
