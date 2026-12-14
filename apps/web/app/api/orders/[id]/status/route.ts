import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const packet = await callProcedure("sp_mark_order_status", [Number(id), String(body.status)]);
    return Response.json({ ok: true, order: firstResult(packet)[0] });
  } catch (error) {
    return jsonError(error);
  }
}
