-- Password login for restaurant and delivery partners.
-- Additive and nullable: existing accounts are untouched and set a password on first use.
ALTER TABLE "food_restaurants" ADD COLUMN "passwordHash" TEXT, ADD COLUMN "passwordUpdatedAt" TIMESTAMP(3);
ALTER TABLE "food_delivery_partners" ADD COLUMN "passwordHash" TEXT, ADD COLUMN "passwordUpdatedAt" TIMESTAMP(3);
