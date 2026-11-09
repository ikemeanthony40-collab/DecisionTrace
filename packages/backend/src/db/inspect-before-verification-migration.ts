import { pool } from "./postgres.js";

async function main() {
  try {
    const identity = await pool.query(
      "SELECT current_database() AS database_name"
    );

    if (identity.rows[0].database_name !== "decisiontrace_test") {
      throw new Error("Wrong database. Inspection stopped.");
    }

    const tables = await pool.query(`
      SELECT
        to_regclass('public.organisation_verification_records') AS verification_table,
        to_regclass('public.schema_migrations') AS migration_history_table
    `);

    const audit = await pool.query(`
      SELECT COUNT(*)::integer AS audit_event_count
      FROM audit_events
    `);

    console.log("\nDATABASE:", identity.rows[0].database_name);
    console.log("\nTABLE EXISTENCE:");
    console.table(tables.rows);
    console.log("\nEXISTING AUDIT EVENTS:");
    console.table(audit.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
