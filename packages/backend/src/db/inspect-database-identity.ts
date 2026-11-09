import { pool } from "./postgres.js";

async function main() {
  try {
    const result = await pool.query(`
      SELECT
        current_database() AS database_name,
        current_user AS database_user,
        current_schema() AS active_schema
    `);

    console.table(result.rows);
  } finally {
    await pool.end();
  }
}

main().catch(console.error);
