import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// One .env at the repo root, shared with the Python worker.
config({ path: "../../.env", quiet: true });

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
});
