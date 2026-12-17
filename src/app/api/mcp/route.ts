import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { crmTools, runCrmTool } from "@/lib/ai";
import { brand } from "@/lib/brand";
import { withDefaults } from "@/lib/settings";
import type { CurrentUser } from "@/lib/session";

/**
 * MCP (Model Context Protocol) endpoint, Streamable HTTP transport, stateless JSON responses.
 * Lets Claude (claude.ai custom connector, Claude Desktop, Claude Code) read and update the CRM
 * as the person whose token is used. Tokens are created in Admin → Claude connection.
 */

export const maxDuration = 60;

async function authenticate(req: Request): Promise<CurrentUser | null> {
  const h = req.headers.get("authorization") ?? "";
  // A Bearer header (Claude Desktop, Claude Code), or the token in the address, because a
  // claude.ai custom connector takes only a URL. The address then acts as a password.
  const token = h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : (new URL(req.url).searchParams.get("key") ?? "").trim();
  if (!token) return null;
  const hash = createHash("sha256").update(token).digest("hex");
  const row = await db.query.apiTokens.findFirst({ where: eq(schema.apiTokens.tokenHash, hash) });
  if (!row) return null;
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, row.userId) });
  if (!user?.active) return null;
  const org = await db.query.organizations.findFirst({ where: eq(schema.organizations.id, user.orgId) });
  if (!org) return null;
  await db.update(schema.apiTokens).set({ lastUsedAt: new Date() }).where(eq(schema.apiTokens.id, row.id));
  return { ...user, org };
}

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

async function handle(user: CurrentUser, msg: Rpc) {
  const ok = (result: unknown) => ({ jsonrpc: "2.0" as const, id: msg.id ?? null, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0" as const, id: msg.id ?? null, error: { code, message } });
  switch (msg.method) {
    case "initialize":
      return ok({
        protocolVersion: (msg.params?.protocolVersion as string) || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: `${brand.key}-crm`, title: brand.appName, version: "0.2.0" },
        instructions: `${brand.appName}. Search before creating records. Read get_company_brain before writing outreach or content. Emails can only be drafted; a person sends them from the CRM. Every change is logged and can be undone in the CRM under Assistant.`,
      });
    case "ping":
      return ok({});
    case "tools/list": {
      const s = withDefaults(user.org.settings);
      return ok({ tools: crmTools(s.stages.map((x) => x.key)).map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema })) });
    }
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const s = withDefaults(user.org.settings);
      if (!crmTools(s.stages.map((x) => x.key)).some((t) => t.name === name)) return err(-32602, `Unknown tool: ${name}`);
      try {
        const out = await runCrmTool(user, name, (msg.params?.arguments as Record<string, unknown>) ?? {});
        return ok({ content: [{ type: "text", text: JSON.stringify(out) }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: (e as Error).message }], isError: true });
      }
    }
    default:
      return msg.id === undefined ? null : err(-32601, `Method not found: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  const user = await authenticate(req);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  let body: Rpc | Rpc[];
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(user, m)))).filter(Boolean);
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
  }
  const out = await handle(user, body);
  return out ? NextResponse.json(out) : new NextResponse(null, { status: 202 });
}

export async function GET() {
  // No server-initiated stream in stateless mode.
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
