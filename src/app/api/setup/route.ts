import { NextResponse } from "next/server";
import { hasBearer } from "@/lib/bearer";
import { migrate } from "@/lib/setup";
import { seedDemo } from "@/lib/seed";
import { brand } from "@/lib/brand";

/**
 * One-time setup for an environment that cannot run `npm run db:migrate` (Cloudflare Workers):
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/setup?seed=1"
 * Creates or updates the tables. With ?seed=1 it also loads the fictional demo data, and only
 * into an empty database. Safe to call again after each deploy.
 * The hourly Cloudflare job calls it with ?auto=1, so a fresh deployment sets itself up. For an
 * agency brand that also loads the starter clients (real data, not demo data) into an empty database.
 */
export async function POST(req: Request) {
  if (!hasBearer(req, process.env.CRON_SECRET)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const applied = await migrate();
  const params = new URL(req.url).searchParams;
  const seed = params.get("seed") === "1" || (params.get("auto") === "1" && brand.modules.clients)
    ? await seedDemo(process.env.SUPERADMIN_EMAIL || "admin@example.com")
    : undefined;
  return NextResponse.json({ ok: true, applied, seed });
}
