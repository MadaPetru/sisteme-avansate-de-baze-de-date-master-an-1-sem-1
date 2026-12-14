import { jsonError } from "@/lib/errors";
import { categoryMapReduce } from "@/lib/picking";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await categoryMapReduce();
    return Response.json({ ok: true, engine: "mapReduce", ...data });
  } catch (error) {
    return jsonError(error, 500);
  }
}
