import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const migrationName = "003_policy_change_impact_lab.sql";
const migrationPath = resolve(here, "migrations", migrationName);
const testEnvPath = resolve(here, "../../../../.env.test");

dotenv.config({ path: testEnvPath, override: true });

if (!process.env.DATABASE_URL) {
  throw new Error(`Test DATABASE_URL is not configured in ${testEnvPath}`);
}

async function main(): Promise<void> {
  // Import only after .env.test has been loaded.
  const { pool } = await import("./postgres.js");
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    const identity = await client.query<{ database_name: string }>(
      "SELECT current_database() AS database_name"
    );
    const databaseName = identity.rows[0]?.database_name;

    if (databaseName !== "decisiontrace_test") {
      throw new Error(
        `Refusing to migrate database '${databaseName ?? "unknown"}'. Only decisiontrace_test is permitted.`
      );
    }

    const requiredTables = [
      "users",
      "cases",
      "decisions",
      "policy_rules",
      "decision_rule_snapshots",
      "rule_results",
    ];
    const tableCheck = await client.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = current_schema()
         AND table_type = 'BASE TABLE'
         AND table_name = ANY($1::text[])`,
      [requiredTables]
    );
    const found = new Set(tableCheck.rows.map((row) => row.table_name));
    const missing = requiredTables.filter((name) => !found.has(name));
    if (missing.length > 0) {
      throw new Error(`Required PostgreSQL tables are missing: ${missing.join(", ")}`);
    }

    const idTypes = await client.query<{
      table_name: string;
      data_type: string;
    }>(
      `SELECT table_name, data_type
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND column_name = 'id'
         AND table_name = ANY($1::text[])`,
      [["users", "cases", "decisions"]]
    );
    const incompatible = idTypes.rows.filter((row) => row.data_type !== "text");
    if (incompatible.length > 0 || idTypes.rowCount !== 3) {
      throw new Error(
        "Expected TEXT primary identifiers on users, cases and decisions; schema check failed."
      );
    }

    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "executionverifier:schema_migrations",
    ]);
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
    if ((existing.rowCount ?? 0) > 0) {
      await client.query("COMMIT");
      transactionStarted = false;
      console.log("Migration already recorded:", migrationName);
      return;
    }

    const migrationSql = await readFile(migrationPath, "utf8");
    await client.query(migrationSql);
    await client.query(
      "INSERT INTO schema_migrations (filename) VALUES ($1)",
      [migrationName]
    );
    await client.query("COMMIT");
    transactionStarted = false;
    console.log("Migration applied and recorded:", migrationName);
    console.log("Verified database:", databaseName);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Policy Change Impact Lab migration failed:",
    error instanceof Error ? error.message : error
  );
  process.exitCode = 1;
});
