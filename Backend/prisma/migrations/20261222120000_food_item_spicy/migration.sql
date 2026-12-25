-- Restaurant-set "Spicy" tag on a dish.
ALTER TABLE "food_items" ADD COLUMN "isSpicy" BOOLEAN NOT NULL DEFAULT false;
