import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.AGENTRL_DATABASE_URL;
if (!databaseUrl) {
  throw new Error("AGENTRL_DATABASE_URL is required");
}

const migrationsDir = path.resolve(
  process.env.AGENTRL_MIGRATIONS_DIR ?? path.join(process.cwd(), "migrations"),
);

const pool = new Pool({ connectionString: databaseUrl });

try {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _agentrl_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const applied = new Set(
    (
      await pool.query<{ name: string }>(
        "SELECT name FROM _agentrl_migrations ORDER BY name",
      )
    ).rows.map((row) => row.name),
  );

  for (const name of (await readdir(migrationsDir)).filter((file) =>
    file.endsWith(".sql"),
  )) {
    if (applied.has(name)) {
      continue;
    }

    const sql = await readFile(path.join(migrationsDir, name), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO _agentrl_migrations (name) VALUES ($1)",
        [name],
      );
      await client.query("COMMIT");
      process.stdout.write(`Applied migration ${name}\n`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
} finally {
  await pool.end();
}

