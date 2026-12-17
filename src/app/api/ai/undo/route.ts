import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/session";
import { undoChanges } from "@/lib/ai";

const Body = z.object({ changeId: z.string().uuid().optional(), runId: z.string().uuid().optional() }).refine((b) => b.changeId || b.runId);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const undone = await undoChanges(user, parsed.data);
  return NextResponse.json({ undone });
}
