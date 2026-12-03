import { NextResponse, type NextRequest } from "next/server";
import { AUTH_SESSION_COOKIE, decodeAuthSession } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { isDepartedEmployee } from "@/lib/employee-employment-status";

const PUBLIC_PATHS = new Set(["/login"]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/api/auth/login" || pathname === "/api/auth/logout") {
    return NextResponse.next();
  }

  if (
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const cookieValue = request.cookies.get(AUTH_SESSION_COOKIE)?.value;
  const session = cookieValue ? decodeAuthSession(cookieValue) : null;
  const hasSession = Boolean(session);
  const isPublic = PUBLIC_PATHS.has(pathname);

  if (pathname.startsWith("/api/")) {
    if (!session) return new NextResponse("Unauthorized", { status: 401 });

    const employee = await prisma.employee.findUnique({
      where: { id: session.employeeId },
      select: { employmentStatusOption: { select: { value: true } } },
    });
    return employee && !isDepartedEmployee(employee)
      ? NextResponse.next()
      : new NextResponse("Unauthorized", { status: 401 });
  }

  if (!hasSession && !isPublic) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (hasSession && isPublic) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/((?!.*\\..*).*)"],
};
