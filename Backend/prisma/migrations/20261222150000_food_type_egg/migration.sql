-- Egg dishes get their own type. Apps from before it read anything that is not
-- Veg as non-veg, so they keep showing egg dishes correctly.
ALTER TYPE "FoodType" ADD VALUE IF NOT EXISTS 'Egg';
