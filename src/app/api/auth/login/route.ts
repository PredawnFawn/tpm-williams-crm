import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { authorizeUrl, microsoftConfigured } from "@/lib/microsoft";

export async function GET(req: Request) {
  if (!microsoftConfigured()) {
    return NextResponse.redirect(new URL("/login?error=Microsoft%20sign-in%20is%20not%20configured%20yet", req.url));
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(state));
  res.cookies.set("ms_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600, secure: process.env.NODE_ENV === "production" });
  return res;
}
