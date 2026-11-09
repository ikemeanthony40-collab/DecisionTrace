import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pool } from "./postgres.js";

const migrationName = "001_organisation_verification_records.sql";
const migrationPath = resolve(
  process.cwd(),
  "src/db/migrations",
  migrationName
);

async function main() {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    const identity = await client.query(
      "SELECT current_database() AS database_name"
    );

    if (identity.rows[0].database_name !== "decisiontrace_test") {
      throw new Error("Refusing to migrate: database is not decisiontrace_test.");
    }

    await client.query("BEGIN");
    transactionStarted = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existing = await client.query(
      "SELECT filename FROM schema_migrations WHERE filename = $1",
      [migrationName]
    );

    if (existing.rowCount && existing.rowCount > 0) {
      await client.query("COMMIT");
      transactionStarted = false;
      console.log("Migration already applied:", migrationName);
      return;
    }

    const migrationSql = readFileSync(migrationPath, "utf8");
    await client.query(migrationSql);

    await client.query(
      "INSERT INTO schema_migrations (filename) VALUES ($1)",
      [migrationName]
    );

    await client.query("COMMIT");
    transactionStarted = false;
    console.log("Migration applied successfully:", migrationName);
  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK");
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Migration failed:",
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;
});
