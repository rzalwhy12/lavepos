/**
 * LavePOS — Supabase SQL migration runner (tanpa Supabase CLI).
 *
 * Pemakaian:
 *   1. Tambahkan ke .env.local (JANGAN pakai prefix NEXT_PUBLIC_):
 *        SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@<host>:5432/postgres
 *   2. Jalankan:  npm.cmd run db:migrate
 *
 * Atau langsung:  node scripts/migrate.mjs "postgresql://..."
 *
 * Setiap file di supabase/migrations dijalankan berurutan dalam satu transaksi
 * dan dicatat di schema privat `lavepos_meta` agar tidak dijalankan dua kali.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const migrationsDir = path.join(rootDir, "supabase", "migrations");

for (const envFile of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(rootDir, envFile));
  } catch {
    // file tidak ada — abaikan
  }
}

const dbUrl = process.argv[2] || process.env.SUPABASE_DB_URL;

if (!dbUrl || /\[YOUR-PASSWORD\]|PASSWORD@HOST/i.test(dbUrl)) {
  console.error(
    "\n[ERROR] Connection string database belum diisi.\n" +
      "Tambahkan SUPABASE_DB_URL ke .env.local, contoh:\n" +
      "  SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@aws-0-xxx.pooler.supabase.com:5432/postgres\n" +
      "Ambil dari Supabase Dashboard → Connect → Connection String → Session pooler.\n"
  );
  process.exit(1);
}

const maskedUrl = dbUrl.replace(/:\/\/([^:]+):([^@]+)@/, "://$1:****@");

const client = new pg.Client({
  connectionString: dbUrl,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
});

async function main() {
  console.log(`Menghubungkan ke ${maskedUrl} ...`);
  await client.connect();
  console.log("Terhubung.\n");

  await client.query(`
    CREATE SCHEMA IF NOT EXISTS lavepos_meta;
    CREATE TABLE IF NOT EXISTS lavepos_meta.migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const files = (await readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const { rows } = await client.query("SELECT name FROM lavepos_meta.migrations");
  const applied = new Set(rows.map((r) => r.name));

  let ranCount = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`- Lewati (sudah dijalankan): ${file}`);
      continue;
    }

    const sql = await readFile(path.join(migrationsDir, file), "utf8");
    console.log(`> Menjalankan: ${file}`);

    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO lavepos_meta.migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      ranCount += 1;
      console.log(`  ✓ Berhasil: ${file}`);
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error(`  ✗ Gagal: ${file}`);
      console.error(`    ${err.message}`);
      if (err.position) console.error(`    (posisi karakter: ${err.position})`);
      throw err;
    }
  }

  // Minta PostgREST memuat ulang cache skema agar tabel baru langsung terbaca via API
  await client.query("NOTIFY pgrst, 'reload schema'");

  console.log(
    ranCount > 0
      ? `\nSelesai. ${ranCount} migrasi berhasil dijalankan.`
      : "\nSemua migrasi sudah terpasang. Tidak ada yang perlu dijalankan."
  );
}

main()
  .catch((err) => {
    if (err.code === "28P01") {
      console.error("\n[ERROR] Password database salah.");
    } else if (err.code === "ENOTFOUND") {
      console.error("\n[ERROR] Host database tidak ditemukan. Periksa connection string.");
    } else if (!err.position) {
      console.error(`\n[ERROR] ${err.message}`);
    }
    process.exitCode = 1;
  })
  .finally(() => client.end().catch(() => {}));
