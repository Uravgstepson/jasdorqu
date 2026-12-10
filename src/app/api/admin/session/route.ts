import { createAdminSession, isAdminSessionValid, verifyAdminPassword, clearAdminSession } from "../../../../features/merchant/server/session";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ authenticated: await isAdminSessionValid() });
}

export async function POST(request: Request) {
  try {
    const { password } = await request.json() as { password?: unknown };
    if (typeof password !== "string" || password.length > 256 || !verifyAdminPassword(password)) {
      return Response.json({ error: "Kata sandi admin tidak valid." }, { status: 401 });
    }
    await createAdminSession();
    return Response.json({ authenticated: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Konfigurasi admin belum tersedia." }, { status: 503 });
  }
}

export async function DELETE() {
  await clearAdminSession();
  return Response.json({ authenticated: false });
}
