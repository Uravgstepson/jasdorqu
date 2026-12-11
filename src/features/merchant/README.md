# PostgreSQL untuk Merchant Management

Merchant Management dan checkout memakai PostgreSQL dari server Next.js.
Katalog customer hanya menampilkan deal database yang eligible. Payment masih
berupa simulasi lokal dan tidak mengubah status order.

## Provider dan environment

Gunakan database PostgreSQL terpisah untuk development/testing. Pilihan hosted
yang dapat dipertimbangkan: [Neon](https://neon.tech/),
[Supabase](https://supabase.com/database), atau PostgreSQL terkelola dari host
aplikasi. Pilih koneksi TLS yang direkomendasikan provider. Untuk fungsi
serverless, gunakan pooled connection URL dari provider bila tersedia; pool
aplikasi dibatasi 1 koneksi per instance produksi dan 5 di development. Sertakan
TLS sesuai URL/config provider (contohnya `sslmode=require`). Konfigurasi
Postgres.js menonaktifkan prepared statements dan pipelining agar kompatibel
dengan transaction pooler serverless.

Production belum diaktifkan pada tahap ini. Jangan gunakan URL production untuk
uji lokal.

1. Buat database development/testing sendiri pada provider pilihan.
2. Salin `.env.example` menjadi `.env.local`.
3. Isi `DATABASE_URL`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, dan
   `GUEST_ORDER_SECRET` dengan nilai privat. Buat secret session acak minimal 32
   karakter. Jangan kirim nilai ini ke chat atau commit `.env.local`.
4. Jalankan `npm run db:migrate` hanya setelah memastikan `DATABASE_URL` adalah
   database development; runner menerapkan migration yang masih pending.
5. Jalankan `npm run db:migrate:status` untuk melihat versi dan checksum yang
   tercatat.
6. Mulai aplikasi dengan `npm run dev`, lalu buka `/admin`.

`DATABASE_URL` hanya dibaca oleh modul `server-only` dan script migration.
Variabel tidak memakai prefix `NEXT_PUBLIC_`. Kegagalan query ditampilkan ke
pengguna sebagai pesan umum; connection string tidak dicetak.

## Migration

`src/features/merchant/schema.sql` adalah migration `0001_merchant_operations`.
Migration `0002_order_transactions` menambah orders, snapshot items, riwayat
status, dan tabel dasar payment. Migration `0003_order_snapshot_guards`
melindungi snapshot order dan item dari perubahan/penghapusan.
Migration `0004_outlet_first_orders` menambahkan kontrol penerimaan order
outlet, identitas customer guest tanpa PII terpisah, snapshot rincian biaya
combined payment, biaya gateway, refund, dan settlement. Biaya jasa dan biaya
tambahan tetap `0` sampai kebijakan biaya disetujui; tabel refund/settlement
hanya fondasi skema dan belum memindahkan uang. Snapshot customer, outlet, dan
jumlah keuangan dilindungi trigger setelah migration ini diterapkan.
Runner mengunci migration, menjalankan DDL dan pencatatan versi dalam satu
transaksi, serta menolak checksum yang berubah setelah migration diterapkan.
Jika skema perlu berubah kemudian, tambahkan file migration bernomor baru dan
perbarui runner; jangan mengedit migration yang sudah tercatat. Perubahan skema
ini tidak menghapus tabel atau data. Foreign key menjaga merchant yang sama
untuk produk, outlet, deal, dan availability; varian harus berasal dari produk
deal terkait. Activity log append-only dan tidak memiliki cascade delete.

Jika migration gagal, transaksi akan di-rollback. Baca error PostgreSQL lokal
tanpa menyalin credential. Periksa juga apakah role database diizinkan membuat
extension/tabel dan apakah ada data lama yang melanggar relasi baru.

## Test dan operasi

- `npm test` menjalankan unit test order, payment, validasi, dan pricing tanpa
  database.
- `npm run test:db` hanya menjalankan PostgreSQL integration test jika
  `DATABASE_TEST_URL` menunjuk database khusus test yang namanya menyertakan
  `test`, `testing`, `integration`, atau `ci`, berbeda dari `DATABASE_URL`, dan
  `JASDORQU_RUN_DB_TESTS=1` disetel. Semua fixture dibatalkan dengan rollback.
- Endpoint `POST /api/orders/quote` membuat quote bertanda tangan dari harga dan
  ketersediaan database. `POST /api/orders` memeriksa ulang quote dalam
  transaksi, menolak harga stale, lalu menyimpan order dan snapshot. Idempotency
  key mencegah order duplikat. `GET /api/orders` hanya mengembalikan riwayat
  terkait cookie guest HttpOnly bertanda tangan.
- Endpoint admin memerlukan session bertanda tangan dan menggunakan query
  parameterized serta transaksi untuk perubahan yang mencatat activity log.
- Endpoint `/api/catalog` hanya mengembalikan deal approved dan aktif dalam
  periode, dengan merchant/outlet/produk/varian aktif dan availability terbaru
  `available`. Harga merchant dan margin tidak dikirim. Checkout mengambil
  quote server-side; deal simulasi tidak dapat menjadi order.
- Customer memilih outlet dari `GET /api/outlets` sebelum membuka katalog.
  Katalog dan quote memerlukan `outletId`; backend mengecek lagi status outlet,
  persetujuan deal, varian, produk, serta ketersediaan terbaru. Pergantian outlet
  saat cart berisi item meminta konfirmasi dan hanya mengosongkan cart setelah
  disetujui.
- Payment attempts UI masih tersimpan lokal. Tabel payment hanya fondasi skema;
  webhook belum memiliki repository server, redirect/browser tidak dapat
  menandai order paid, dan tidak ada provider pembayaran sungguhan yang
  terintegrasi.
- Belum tersedia seed development. Buat data uji melalui `/admin`; hindari data
  pelanggan nyata.

### Backup dan pemisahan environment

Gunakan fitur backup/snapshot provider atau `pg_dump` ke file lokal yang aman.
Restore hanya ke database development/test yang dituju setelah memeriksa target
connection secara lokal; tidak ada backup atau restore yang dijalankan oleh app.
Untuk mengganti URL, ubah `.env.local` dan restart server. Production harus
memiliki secret dan database tersendiri, tetapi belum menjadi bagian dari Stage
7C.

## Batas verifikasi

Database lokal belum diverifikasi pada mesin ini. Tanpa target development yang
teridentifikasi dan `DATABASE_TEST_URL` khusus test, koneksi, migration,
integrity constraint, dan alur API PostgreSQL belum terbukti end-to-end. Jangan
menyatakan migration applied atau integration verified sebelum uji berhasil.
