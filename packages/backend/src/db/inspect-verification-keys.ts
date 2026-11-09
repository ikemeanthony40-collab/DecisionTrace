import dotenv from "dotenv";
import { resolve } from "node:path";
import { pool } from "./postgres.js";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });

async function main() {
  try {
    const result = await pool.query(`
      SELECT
        tbl.relname AS table_name,
        con.conname AS constraint_name,
        con.contype AS constraint_type,
        pg_get_constraintdef(con.oid) AS definition
      FROM pg_constraint con
      JOIN pg_class tbl ON tbl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = tbl.relnamespace
      WHERE ns.nspname = 'public'
        AND tbl.relname IN ('decisions', 'cases', 'users')
        AND con.contype IN ('p', 'f')
      ORDER BY tbl.relname, con.contype, con.conname
    `);

    console.log("\nPRIMARY AND FOREIGN KEY CONSTRAINTS:");
    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
