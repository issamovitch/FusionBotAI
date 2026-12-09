-- Count JVZoo retries on the same transaction without inserting a duplicate row.
ALTER TABLE "JvzooTxn" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 1;
