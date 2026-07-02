import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://huyentry:huyentry_dev@localhost:5432/huyentry',
  max: 20,
});

export const db = drizzle(pool, { schema });
export { schema };
