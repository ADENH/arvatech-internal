import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;

// postgres.js connects lazily, so importing this module never opens a socket.
const sql = postgres(url ?? "postgres://invalid/unset", { max: 10 });

export const db = drizzle(sql, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
