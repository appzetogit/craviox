-- Tag engine: automatic Bestseller / Trending / Top rated with admin overrides.
-- Additive only.

-- Effective tags, denormalised for listings.
ALTER TABLE "food_items" ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "food_restaurants" ADD COLUMN "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "food_tag_settings" (
    "id" VARCHAR(24) NOT NULL DEFAULT 'default',
    "autoEnabled" BOOLEAN NOT NULL DEFAULT true,
    "timezone" VARCHAR(40) NOT NULL DEFAULT 'Asia/Kolkata',
    "shortWindowDays" INTEGER NOT NULL DEFAULT 7,
    "longWindowDays" INTEGER NOT NULL DEFAULT 30,
    "maxOrdersPerCustomer" INTEGER NOT NULL DEFAULT 3,
    "restaurantMinOrders" INTEGER NOT NULL DEFAULT 20,
    "restaurantTopN" INTEGER NOT NULL DEFAULT 10,
    "dishMinOrders" INTEGER NOT NULL DEFAULT 10,
    "dishTopN" INTEGER NOT NULL DEFAULT 3,
    "trendingMinGrowthPct" INTEGER NOT NULL DEFAULT 50,
    "trendingMinRecentOrders" INTEGER NOT NULL DEFAULT 10,
    "dishTrendingMinRecentOrders" INTEGER NOT NULL DEFAULT 5,
    "topRatedMinRating" DECIMAL(2,1) NOT NULL DEFAULT 4.3,
    "topRatedMinReviews" INTEGER NOT NULL DEFAULT 20,
    "dishTopRatedMinReviews" INTEGER NOT NULL DEFAULT 10,
    "weights" JSONB NOT NULL DEFAULT '{"orders7": 0.25, "orders30": 0.25, "rating": 0.15, "repeat": 0.1, "completion": 0.1, "cancellation": 0.1, "growth": 0.05}',
    "lastRunAt" TIMESTAMP(3),
    "lastRunSummary" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "food_tag_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_tag_assignments" (
    "id" VARCHAR(24) NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'),
    "entityType" VARCHAR(12) NOT NULL,
    "entityId" VARCHAR(24) NOT NULL,
    "restaurantId" VARCHAR(24) NOT NULL,
    "zoneId" VARCHAR(24),
    "tag" VARCHAR(20) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "active" BOOLEAN NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rank" INTEGER,
    "stats" JSONB NOT NULL DEFAULT '{}',
    "reason" TEXT NOT NULL DEFAULT '',
    "expiresAt" TIMESTAMP(3),
    "actorId" VARCHAR(24),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "food_tag_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "food_tag_history" (
    "id" VARCHAR(24) NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex'),
    "entityType" VARCHAR(12) NOT NULL,
    "entityId" VARCHAR(24) NOT NULL,
    "restaurantId" VARCHAR(24) NOT NULL,
    "tag" VARCHAR(20) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "score" DOUBLE PRECISION,
    "reason" TEXT NOT NULL DEFAULT '',
    "actorId" VARCHAR(24),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "food_tag_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "food_tag_assignments_entityType_tag_active_idx" ON "food_tag_assignments"("entityType", "tag", "active");

-- CreateIndex
CREATE INDEX "food_tag_assignments_restaurantId_idx" ON "food_tag_assignments"("restaurantId");

-- CreateIndex
CREATE INDEX "food_tag_assignments_zoneId_idx" ON "food_tag_assignments"("zoneId");

-- CreateIndex
CREATE INDEX "food_tag_assignments_source_expiresAt_idx" ON "food_tag_assignments"("source", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "food_tag_assignments_entityType_entityId_tag_source_key" ON "food_tag_assignments"("entityType", "entityId", "tag", "source");

-- CreateIndex
CREATE INDEX "food_tag_history_entityType_entityId_createdAt_idx" ON "food_tag_history"("entityType", "entityId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "food_tag_history_restaurantId_createdAt_idx" ON "food_tag_history"("restaurantId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "food_tag_history_createdAt_idx" ON "food_tag_history"("createdAt" DESC);

-- The highlightBadge set by hand before this engine existed is now derived;
-- clear it so the first run starts from real data.
UPDATE "food_restaurants" SET "highlightBadge" = NULL WHERE "highlightBadge" IS NOT NULL;
