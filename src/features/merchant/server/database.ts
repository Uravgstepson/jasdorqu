import "server-only";
import postgres from "postgres";

const globalForPostgres = globalThis as typeof globalThis & {
  jasdorquPostgres?: ReturnType<typeof postgres>;
};

export function getDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url?.trim()) throw new Error("DATABASE_URL belum dikonfigurasi. Isi environment server lalu restart aplikasi.");
  globalForPostgres.jasdorquPostgres ??= postgres(url, {
    max: process.env.NODE_ENV === "development" ? 5 : 1,
    max_pipeline: 1,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
  });
  return globalForPostgres.jasdorquPostgres;
}
