import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getCurrentUser } from "@/lib/session";
import { adminConsentUrl, microsoftConfigured } from "@/lib/microsoft";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return NextResponse.redirect(new URL("/", req.url));
  if (!microsoftConfigured()) {
    return NextResponse.redirect(new URL("/admin?error=Add%20MS_CLIENT_ID%20and%20MS_CLIENT_SECRET%20first", req.url));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(adminConsentUrl(state));
  res.cookies.set("consent_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 900, secure: process.env.NODE_ENV === "production" });
  return res;
}
