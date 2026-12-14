import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({ count: 10 }));
    const packet = await callProcedure("sp_chaos_burst_orders", [Number(body.count ?? 10)]);
    return Response.json({ ok: true, result: firstResult(packet)[0] });
  } catch (error) {
    return jsonError(error);
  }
}
