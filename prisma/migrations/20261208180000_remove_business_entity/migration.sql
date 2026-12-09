-- FusionBot now has only admins and agencies. Bots belong directly to agencies.
-- Business users (and their data) are removed; bots are preserved by dropping the
-- bot -> business link before the Business table is dropped.

-- 1. Remove business logins first so the Role enum can be narrowed.
DELETE FROM "User" WHERE role = 'business';

-- 2. Detach bots from businesses (bot rows are kept).
ALTER TABLE "Bot" DROP CONSTRAINT IF EXISTS "Bot_businessId_fkey";
DROP INDEX IF EXISTS "Bot_businessId_idx";
ALTER TABLE "Bot" DROP COLUMN IF EXISTS "businessId";

-- 3. Remove the business/agency links on users.
ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_businessId_fkey";
DROP INDEX IF EXISTS "User_businessId_idx";
ALTER TABLE "User" DROP COLUMN IF EXISTS "businessId";

ALTER TABLE "User" DROP CONSTRAINT IF EXISTS "User_agencyId_fkey";
DROP INDEX IF EXISTS "User_agencyId_idx";
ALTER TABLE "User" DROP COLUMN IF EXISTS "agencyId";

-- 4. Drop the Business table (its bots were detached above).
DROP TABLE IF EXISTS "Business";

-- 5. Narrow the Role enum to admin and agency.
ALTER TYPE "Role" RENAME TO "Role_old";
CREATE TYPE "Role" AS ENUM ('admin', 'agency');
ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role" USING "role"::text::"Role";
DROP TYPE "Role_old";
