import "server-only";

export function isPreviewModeEnabled(): boolean {
  if (process.env.JASDORQU_APP_ENV === "production") return false;
  if (process.env.NODE_ENV === "development") {
    return process.env.JASDORQU_PREVIEW_MODE !== "disabled";
  }
  return process.env.JASDORQU_APP_ENV === "staging" &&
    process.env.JASDORQU_PREVIEW_STAGING_APPROVED === "true";
}

export function assertPreviewMode(): void {
  if (!isPreviewModeEnabled()) {
    throw new Error("Development Preview Mode tidak diizinkan pada environment ini.");
  }
}
