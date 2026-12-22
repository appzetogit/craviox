-- Admin-set restaurant tag (bestseller | popular | trending | top_rated). Additive, nullable.
ALTER TABLE "food_restaurants" ADD COLUMN "highlightBadge" VARCHAR(20);
