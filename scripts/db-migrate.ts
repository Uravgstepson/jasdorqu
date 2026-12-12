import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import postgres from "postgres";

loadEnvConfig(process.cwd());

const url = process.env.DATABASE_URL;
if (!url?.trim()) {
  console.error("DATABASE_URL belum dikonfigurasi. Salin .env.example ke .env.local dan isi dari provider PostgreSQL development.");
  process.exit(1);
}

const migrations = [
  { version: "0001_merchant_operations", path: resolve(process.cwd(), "src/features/merchant/schema.sql") },
  { version: "0002_order_transactions", path: resolve(process.cwd(), "src/features/merchant/migrations/0002_order_transactions.sql") },
  { version: "0003_order_snapshot_guards", path: resolve(process.cwd(), "src/features/merchant/migrations/0003_order_snapshot_guards.sql") },
  { version: "0004_outlet_first_orders", path: resolve(process.cwd(), "src/features/merchant/migrations/0004_outlet_first_orders.sql") },
  { version: "0005_payment_gateway_foundation", path: resolve(process.cwd(), "src/features/merchant/migrations/0005_payment_gateway_foundation.sql") },
];
const preparedMigrations = await Promise.all(migrations.map(async (migration) => {
  const contents = await readFile(migration.path, "utf8");
  return { ...migration, checksum: createHash("sha256").update(contents).digest("hex") };
}));
const sql = postgres(url, { max: 1, connect_timeout: 10, idle_timeout: 5 });

try {
  if (process.argv.includes("--status")) {
    const [ledger] = await sql`SELECT to_regclass('jasdorqu_schema_migrations') AS name`;
    if (!ledger?.name) console.log("Belum ada migration JasdorQU yang tercatat.");
    else {
      const rows = await sql`SELECT version, checksum, applied_at FROM jasdorqu_schema_migrations ORDER BY version`;
      const applied = new Map(rows.map((row) => [String(row.version), row]));
      if (!rows.length) console.log("Belum ada migration JasdorQU yang tercatat.");
      for (const migration of preparedMigrations) {
        const row = applied.get(migration.version);
        if (!row) console.log(`${migration.version} | pending`);
        else if (row.checksum !== migration.checksum) throw new Error(`Checksum ${migration.version} berbeda; jangan mengedit migration yang sudah diterapkan.`);
        else console.log(`${migration.version} | applied | ${row.applied_at}`);
      }
    }
  } else {
    const result = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(74192026001)`;
      await tx`CREATE TABLE IF NOT EXISTS jasdorqu_schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;
      const applied = await tx`SELECT version,checksum FROM jasdorqu_schema_migrations FOR UPDATE`;
      const appliedByVersion = new Map(applied.map((row) => [String(row.version), String(row.checksum)]));
      const messages: string[] = [];
      for (const migration of preparedMigrations) {
        const priorChecksum = appliedByVersion.get(migration.version);
        if (priorChecksum) {
          if (priorChecksum !== migration.checksum) throw new Error(`Migration ${migration.version} berubah setelah diterapkan. Tambahkan migration bernomor baru.`);
          messages.push(`${migration.version} sudah diterapkan`);
          continue;
        }
        await tx.file(migration.path).simple();
        await tx`INSERT INTO jasdorqu_schema_migrations (version,checksum) VALUES (${migration.version},${migration.checksum})`;
        messages.push(`${migration.version} diterapkan`);
      }
      return messages.join("; ");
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
