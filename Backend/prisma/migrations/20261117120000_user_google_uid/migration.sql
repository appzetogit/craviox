-- Google sign-in: link a customer to a Firebase Google uid.
-- Additive and nullable, so existing phone-only accounts are untouched.
ALTER TABLE "food_users" ADD COLUMN "googleUid" VARCHAR(128);
CREATE UNIQUE INDEX "food_users_googleUid_key" ON "food_users"("googleUid");
