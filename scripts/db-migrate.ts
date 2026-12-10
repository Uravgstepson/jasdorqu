import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url?.trim()) {
  console.error("DATABASE_URL belum dikonfigurasi. Salin .env.example ke .env.local dan isi dari provider PostgreSQL development.");
  process.exit(1);
}

const migrationPath = resolve(process.cwd(), "src/features/merchant/schema.sql");
const migration = await readFile(migrationPath, "utf8");
const checksum = createHash("sha256").update(migration).digest("hex");
const sql = postgres(url, { max: 1, connect_timeout: 10, idle_timeout: 5 });

try {
  if (process.argv.includes("--status")) {
    const [ledger] = await sql`SELECT to_regclass('jasdorqu_schema_migrations') AS name`;
    if (!ledger?.name) console.log("Belum ada migration JasdorQU yang tercatat.");
    else {
      const rows = await sql`SELECT version, checksum, applied_at FROM jasdorqu_schema_migrations ORDER BY version`;
      if (!rows.length) console.log("Belum ada migration JasdorQU yang tercatat.");
      else for (const row of rows) console.log(`${row.version} | ${row.applied_at} | ${row.checksum}`);
    }
  } else {
    const result = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(74192026001)`;
      await tx`CREATE TABLE IF NOT EXISTS jasdorqu_schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;
      const prior = await tx`SELECT checksum FROM jasdorqu_schema_migrations WHERE version='0001_merchant_operations' FOR UPDATE`;
      if (prior.length) {
        if (prior[0].checksum !== checksum) throw new Error("Migration 0001 berubah setelah diterapkan. Buat migration bernomor baru; jangan mengedit riwayat.");
        return "Migration 0001 sudah diterapkan; tidak ada perubahan.";
      }
      await tx.file(migrationPath).simple();
      await tx`INSERT INTO jasdorqu_schema_migrations (version,checksum) VALUES ('0001_merchant_operations',${checksum})`;
      return "Migration 0001 berhasil diterapkan.";
    });
    console.log(result);
  }
} catch (error) {
  const detail = error instanceof Error ? error.message.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[connection string redacted]") : "unknown error";
  console.error(`Operasi migration gagal: ${detail}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
