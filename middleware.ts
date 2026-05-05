import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(req: NextRequest) {
  const user = process.env.ACCESS_USER;
  const pass = process.env.ACCESS_PASS;
  if (!user || !pass) return NextResponse.next();

  const p = req.nextUrl.pathname;
  if (p === "/api/health" || p.startsWith("/outputs/")) {
    return NextResponse.next();
  }

  const header = req.headers.get("authorization");
  if (!header?.startsWith("Basic ")) return unauth();

  let decoded: string;
  try {
    decoded = atob(header.slice(6));
  } catch {
    return unauth();
  }
  const [u, ...rest] = decoded.split(":");
  if (u !== user || rest.join(":") !== pass) return unauth();

  return NextResponse.next();
}

function unauth() {
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Pixie UGC"' },
  });
}

export const config = {
  matcher: "/((?!_next/static|_next/image|favicon).*)",
};
