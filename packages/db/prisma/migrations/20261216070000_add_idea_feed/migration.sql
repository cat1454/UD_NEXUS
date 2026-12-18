-- CreateTable
CREATE TABLE "feed_posts" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "competition_id" UUID,
    "body" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'VISIBLE',
    "source" VARCHAR(16) NOT NULL DEFAULT 'DIRECT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_aliases" (
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "alias" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_aliases_pkey" PRIMARY KEY ("post_id","user_id")
);

-- CreateTable
CREATE TABLE "feed_comments" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "direction_tag" VARCHAR(20) NOT NULL,
    "body" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'VISIBLE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feed_reactions" (
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_reactions_pkey" PRIMARY KEY ("post_id","user_id","kind")
);

-- CreateTable
CREATE TABLE "feed_connections" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "comment_id" UUID NOT NULL,
    "poster_id" UUID NOT NULL,
    "commenter_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'REQUESTED',
    "request_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "opened_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "reveal_deadline" TIMESTAMPTZ(6),
    "reveal_by_poster" BOOLEAN NOT NULL DEFAULT false,
    "reveal_by_commenter" BOOLEAN NOT NULL DEFAULT false,
    "revealed_at" TIMESTAMPTZ(6),
    "closed_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feed_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alias_blocks" (
    "id" UUID NOT NULL,
    "blocker_id" UUID NOT NULL,
    "blocked_user_id" UUID NOT NULL,
    "context_type" VARCHAR(20) NOT NULL,
    "context_id" UUID NOT NULL,
    "alias" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alias_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_feed_posts_author_time" ON "feed_posts"("author_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_feed_posts_comp_time" ON "feed_posts"("competition_id", "created_at" DESC) WHERE ((status)::text = 'VISIBLE'::text);

-- CreateIndex
CREATE INDEX "idx_feed_posts_time" ON "feed_posts"("created_at" DESC) WHERE ((status)::text = 'VISIBLE'::text);

-- CreateIndex
CREATE UNIQUE INDEX "feed_aliases_post_id_alias_key" ON "feed_aliases"("post_id", "alias");

-- CreateIndex
CREATE INDEX "idx_feed_comments_post_time" ON "feed_comments"("post_id", "created_at");

-- CreateIndex
CREATE INDEX "idx_feed_comments_author_time" ON "feed_comments"("author_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_feed_conn_post" ON "feed_connections"("post_id", "status");

-- CreateIndex
CREATE INDEX "idx_feed_conn_poster" ON "feed_connections"("poster_id", "status");

-- CreateIndex
CREATE INDEX "idx_feed_conn_commenter" ON "feed_connections"("commenter_id", "status");

-- CreateIndex
CREATE INDEX "idx_feed_conn_requester_time" ON "feed_connections"("requester_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_feed_conn_request_expiry" ON "feed_connections"("status", "request_expires_at");

-- CreateIndex
CREATE INDEX "idx_feed_conn_expiry" ON "feed_connections"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "ux_feed_conn_pair_active" ON "feed_connections"("post_id", "commenter_id") WHERE (status IN ('REQUESTED','OPEN','REVEALED'));

-- CreateIndex
CREATE INDEX "idx_alias_blocks_blocked" ON "alias_blocks"("blocked_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "ux_alias_blocks_pair" ON "alias_blocks"("blocker_id", "blocked_user_id");

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_posts" ADD CONSTRAINT "feed_posts_competition_id_fkey" FOREIGN KEY ("competition_id") REFERENCES "competitions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_aliases" ADD CONSTRAINT "feed_aliases_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_aliases" ADD CONSTRAINT "feed_aliases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_comments" ADD CONSTRAINT "feed_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_reactions" ADD CONSTRAINT "feed_reactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connections" ADD CONSTRAINT "feed_connections_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "feed_posts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connections" ADD CONSTRAINT "feed_connections_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "feed_comments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connections" ADD CONSTRAINT "feed_connections_poster_id_fkey" FOREIGN KEY ("poster_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connections" ADD CONSTRAINT "feed_connections_commenter_id_fkey" FOREIGN KEY ("commenter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connections" ADD CONSTRAINT "feed_connections_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feed_connections" ADD CONSTRAINT "feed_connections_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alias_blocks" ADD CONSTRAINT "alias_blocks_blocker_id_fkey" FOREIGN KEY ("blocker_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alias_blocks" ADD CONSTRAINT "alias_blocks_blocked_user_id_fkey" FOREIGN KEY ("blocked_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Tab 3 domain constraints
ALTER TABLE feed_posts ADD CHECK (char_length(body) BETWEEN 1 AND 300),
 ADD CHECK (status IN ('VISIBLE','AUTO_HIDDEN','REMOVED')),
 ADD CHECK (source IN ('DIRECT','ELIMINATED_TEAM'));
ALTER TABLE feed_comments ADD CHECK (char_length(body) BETWEEN 1 AND 500),
 ADD CHECK (status IN ('VISIBLE','AUTO_HIDDEN','REMOVED')),
 ADD CHECK (direction_tag IN ('TECH_CONTRIBUTION','BUSINESS_CRITIQUE','RISK','JOIN_TEAM'));
ALTER TABLE feed_reactions ADD CHECK (kind IN ('CREATIVE','FEASIBLE','IMPACTFUL','NEEDS_WORK'));
ALTER TABLE alias_blocks ADD CHECK (context_type IN ('FEED_POST','DROP_ROOM','FEED_CONNECTION','SAVED_CONNECTION'));
ALTER TABLE feed_connections ADD CHECK (commenter_id <> poster_id),
 ADD CHECK (requester_id IN (poster_id,commenter_id)),
 ADD CHECK (status IN ('REQUESTED','REQUEST_EXPIRED','OPEN','EXPIRED','CLOSED','REVEALED')),
 ADD CHECK ((expires_at IS NULL AND reveal_deadline IS NULL) OR (reveal_deadline = expires_at + interval '24 hours'));
