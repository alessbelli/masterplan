/**
 * The migrations this code needs, in order. `/health` returns 503 until the
 * database has applied all of them, so a deploy that skipped its migrations is
 * visible immediately instead of failing on the first query that needs them.
 * Add a file to `migrations/` *and* its name here.
 */
export const MIGRATIONS = ["0001_init.sql", "0002_schema.sql"] as const;
