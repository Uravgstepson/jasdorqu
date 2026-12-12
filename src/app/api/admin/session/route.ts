import { createAdminSession, isAdminSessionValid, verifyAdminPassword, clearAdminSession } from "../../../../features/merchant/server/session";
import { isPreviewModeEnabled } from "../../../../features/preview/server/preview-mode";

export const runtime = "nodejs";

export async function GET() {
  const previewMode = isPreviewModeEnabled();
  return Response.json({ authenticated: previewMode || await isAdminSessionValid(), previewMode });
}

export async function POST(request: Request) {
  if (isPreviewModeEnabled()) return Response.json({ authenticated: true, previewMode: true });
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
  if (isPreviewModeEnabled()) return Response.json({ authenticated: false, previewMode: true });
  await clearAdminSession();
  return Response.json({ authenticated: false });
}
