import mysql, { type ProcedureCallPacket, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";

const PROCEDURES = new Set([
  "sp_create_order",
  "sp_add_order_item",
  "sp_finalize_order",
  "sp_cancel_order",
  "sp_adjust_inventory",
  "sp_daily_sales_report",
  "sp_list_customers",
  "sp_list_products",
  "sp_list_inventory",
  "sp_list_orders",
  "sp_get_order_details",
  "sp_mark_order_status",
  "sp_source_counts",
  "sp_chaos_burst_orders",
]);

const FUNCTIONS = new Set(["fn_available_stock", "fn_order_total", "fn_customer_discount"]);

let pool: mysql.Pool | null = null;

export function getPool() {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.MYSQL_HOST ?? "127.0.0.1",
      port: Number(process.env.MYSQL_PORT ?? 3306),
      user: process.env.MYSQL_USER ?? "zilnic_app",
      password: process.env.MYSQL_PASSWORD ?? "zilnic_app",
      database: process.env.MYSQL_DATABASE ?? "zilnic",
      waitForConnections: true,
      connectionLimit: 10,
      namedPlaceholders: false,
      multipleStatements: false,
    });
  }
  return pool;
}

export async function callProcedure(name: string, params: unknown[] = []) {
  if (!PROCEDURES.has(name)) {
    throw new Error(`Procedură nepermisă: ${name}`);
  }
  const placeholders = params.map(() => "?").join(", ");
  const sql = `CALL ${name}(${placeholders})`;
  const [packet] = await getPool().query<ProcedureCallPacket>(sql, params);
  return packet;
}

export function firstResult<T = RowDataPacket>(packet: ProcedureCallPacket): T[] {
  if (Array.isArray(packet) && Array.isArray(packet[0])) {
    return packet[0] as T[];
  }
  if (Array.isArray(packet) && packet.length && !("affectedRows" in (packet[0] as ResultSetHeader))) {
    return packet as unknown as T[];
  }
  return [];
}

export function nthResult<T = RowDataPacket>(packet: ProcedureCallPacket, index: number): T[] {
  if (Array.isArray(packet) && Array.isArray(packet[index])) {
    return packet[index] as T[];
  }
  return [];
}

export async function callFunction(name: string, params: unknown[] = []) {
  if (!FUNCTIONS.has(name)) {
    throw new Error(`Funcție nepermisă: ${name}`);
  }
  const placeholders = params.map(() => "?").join(", ");
  const sql = `SELECT ${name}(${placeholders}) AS value`;
  const [rows] = await getPool().query<RowDataPacket[]>(sql, params);
  return rows[0]?.value ?? null;
}
