// One-off (and repeatable) upgrade to multi-hospital support. The server
// also runs this on start-up; use this script to run it on its own.
require("dotenv").config();
const mongoose = require("mongoose");
const connectDB = require("../src/config/db");
const { migrateOrganizations } = require("../src/services/organizationMigration");

(async () => {
  await connectDB();
  const summary = await migrateOrganizations();
  console.log("[migrate] done:", JSON.stringify(summary));
  await mongoose.connection.close();
  process.exit(0);
})().catch((err) => {
  console.error("[migrate] failed:", err);
  process.exit(1);
});
