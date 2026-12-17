import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Optimistic check only: pages and actions verify the session themselves.
export function proxy(request: NextRequest) {
  if (!request.cookies.has("tpmw_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api|_next/static|_next/image|favicon.ico|icon.png|logo-).*)"],
};
