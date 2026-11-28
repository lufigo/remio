import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

export const createDb = (pool: Pool) => drizzle(pool);
export type Db = ReturnType<typeof createDb>;
