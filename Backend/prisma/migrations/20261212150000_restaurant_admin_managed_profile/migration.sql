-- Screenshots/images a restaurant attaches to a support ticket (URLs from
-- /food/restaurant/upload-attachment). Additive, defaults to an empty list.
ALTER TABLE "food_restaurant_support_tickets" ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';

-- Set once an approved restaurant is sent back to review by an owner edit, so
-- the owner-side profile lock (approved restaurants edit only name, basic
-- details and timings) keeps holding while it waits for re-approval.
ALTER TABLE "food_restaurants" ADD COLUMN "adminManagedProfile" BOOLEAN NOT NULL DEFAULT false;
