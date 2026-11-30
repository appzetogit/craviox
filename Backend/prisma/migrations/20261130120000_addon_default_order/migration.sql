-- Add-ons module: default option flag and option order within a group.
-- Additive with defaults, so existing add-ons are untouched.
ALTER TABLE "food_addons" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "food_addons" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
