import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const packet = await callProcedure("sp_cancel_order", [Number(id)]);
    return Response.json({ ok: true, order: firstResult(packet)[0] });
  } catch (error) {
    return jsonError(error);
  }
}
