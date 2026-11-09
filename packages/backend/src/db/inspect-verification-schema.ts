import dotenv from "dotenv";
import { resolve } from "node:path";
import { pool } from "./postgres.js";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });

async function main() {
  try {
    const columns = await pool.query(`
      SELECT table_name, column_name, data_type, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('decisions', 'cases', 'users', 'audit_events')
      ORDER BY table_name, ordinal_position
    `);

    console.log("\nTABLE COLUMNS:");
    console.table(columns.rows);

    const constraints = await pool.query(`
      SELECT con.conname AS constraint_name,
             pg_get_constraintdef(con.oid) AS constraint_definition
      FROM pg_constraint con
      JOIN pg_class tbl ON tbl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      WHERE ns.nspname = 'public'
        AND tbl.relname = 'audit_events'
        AND con.contype = 'c'
      ORDER BY con.conname
    `);

    console.log("\nAUDIT EVENT CHECK CONSTRAINTS:");
    console.table(constraints.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
