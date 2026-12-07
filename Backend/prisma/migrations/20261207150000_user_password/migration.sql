-- Optional password login for customers. Additive and nullable: phone OTP and
-- Google sign-in are unaffected.
ALTER TABLE "food_users" ADD COLUMN "passwordHash" TEXT;
ALTER TABLE "food_users" ADD COLUMN "passwordUpdatedAt" TIMESTAMP(3);
