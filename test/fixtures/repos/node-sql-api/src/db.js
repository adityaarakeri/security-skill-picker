import pg from 'pg';
const pool = new pg.Pool();
export async function findOrder(id) {
  return pool.query(`SELECT id, total FROM orders WHERE id = ${id}`);
}
