import { connectPost } from "@/lib/connect";
import { jsonError } from "@/lib/errors";

export async function POST(_request: Request, context: { params: Promise<{ name: string }> }) {
  try {
    const { name } = await context.params;
    if (!["zilnic-mysql-source", "zilnic-mongo-sink"].includes(name)) {
      return jsonError(new Error("Conector necunoscut"), 400);
    }
    await connectPost(`/connectors/${name}/restart`);
    return Response.json({ ok: true, action: "restart", name });
  } catch (error) {
    return jsonError(error, 500);
  }
}
