import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { authorizeUrl, microsoftConfigured } from "@/lib/microsoft";
import { googleAuthorizeUrl, googleConfigured } from "@/lib/google";
import { isGoogle } from "@/lib/brand";

export async function GET(req: Request) {
  const configured = isGoogle ? googleConfigured() : microsoftConfigured();
  if (!configured) {
    const which = isGoogle ? "Google" : "Microsoft";
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(`${which} sign-in is not configured yet`)}`, req.url));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(isGoogle ? googleAuthorizeUrl(state) : authorizeUrl(state));
  res.cookies.set("ms_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600, secure: process.env.NODE_ENV === "production" });
  return res;
}
