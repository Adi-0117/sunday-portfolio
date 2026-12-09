import "server-only";

import path from "node:path";

import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

// Locally, one .env at the repo root is shared with the worker and drizzle-kit.
// On Vercel the platform sets DATABASE_URL and this is a no-op.
config({ path: path.resolve(process.cwd(), "../../.env"), quiet: true });

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (see .env.example at the repo root)");

// Reuse one client across hot reloads in dev.
const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };
// Neon's pooled endpoint (PgBouncer, transaction mode) can't keep prepared statements.
const pooled = url.includes("-pooler.");
const client = globalForDb.pg ?? postgres(url, { max: pooled ? 3 : 5, prepare: !pooled });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema });
export { schema };
