import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const packet = await callProcedure("sp_list_orders");
    return Response.json({ ok: true, orders: firstResult(packet) });
  } catch (error) {
    return jsonError(error, 500);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const packet = await callProcedure("sp_create_order", [
      Number(body.customerId),
      String(body.channel ?? "click_collect"),
      body.notes ?? null,
    ]);
    return Response.json({ ok: true, order: firstResult(packet)[0] });
  } catch (error) {
    return jsonError(error);
  }
}
