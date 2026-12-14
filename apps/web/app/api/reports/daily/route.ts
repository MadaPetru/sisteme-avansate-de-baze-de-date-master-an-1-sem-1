import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const date = new URL(request.url).searchParams.get("date") ?? new Date().toISOString().slice(0, 10);
    const packet = await callProcedure("sp_daily_sales_report", [date]);
    return Response.json({ ok: true, report: firstResult(packet)[0] ?? null });
  } catch (error) {
    return jsonError(error, 500);
  }
}
