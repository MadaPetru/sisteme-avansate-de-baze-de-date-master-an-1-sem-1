import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const packet = await callProcedure("sp_add_order_item", [
      Number(id),
      Number(body.productId),
      Number(body.quantity),
    ]);
    return Response.json({ ok: true, items: firstResult(packet) });
  } catch (error) {
    return jsonError(error);
  }
}
