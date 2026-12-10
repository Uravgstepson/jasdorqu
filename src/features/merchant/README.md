# PostgreSQL untuk Merchant Management

Merchant Management memakai PostgreSQL dari server Next.js. Checkout dan order
tetap memakai alur simulasi lokal; katalog database bersifat read-only.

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
3. Isi `DATABASE_URL`, `ADMIN_PASSWORD`, dan `ADMIN_SESSION_SECRET` dengan nilai
   privat. Buat secret session acak minimal 32 karakter. Jangan kirim nilai ini
   ke chat atau commit `.env.local`.
4. Jalankan `npm run db:migrate` untuk menerapkan migration `0001`.
5. Jalankan `npm run db:migrate:status` untuk melihat versi dan checksum yang
   tercatat.
6. Mulai aplikasi dengan `npm run dev`, lalu buka `/admin`.

`DATABASE_URL` hanya dibaca oleh modul `server-only` dan script migration.
Variabel tidak memakai prefix `NEXT_PUBLIC_`. Kegagalan query ditampilkan ke
pengguna sebagai pesan umum; connection string tidak dicetak.

## Migration

`src/features/merchant/schema.sql` adalah migration `0001_merchant_operations`.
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

- `npm run test` menjalankan unit test validasi/pricing tanpa database.
- Setelah DATABASE_URL development diisi, `npm run db:migrate` menguji koneksi
  sekaligus migration. Jalankan lagi untuk memastikan migration dikenali sebagai
  sudah diterapkan dan tidak dieksekusi ulang.
- Endpoint admin memerlukan session bertanda tangan dan menggunakan query
  parameterized serta transaksi untuk perubahan yang mencatat activity log.
- Endpoint `/api/catalog` hanya mengembalikan deal approved dan aktif dalam
  periode, dengan merchant/outlet/produk/varian aktif dan availability terbaru
  `available`. Harga merchant dan margin tidak dikirim. Endpoint ini tidak
  membuat checkout atau order database.
- Belum tersedia seed development. Buat data uji melalui `/admin`; hindari data
  pelanggan nyata.

### Backup dan pemisahan environment

Gunakan fitur backup/snapshot provider atau `pg_dump` ke file lokal yang aman.
Restore hanya ke database development/test yang dituju setelah memeriksa target
connection secara lokal; tidak ada backup atau restore yang dijalankan oleh app.
Untuk mengganti URL, ubah `.env.local` dan restart server. Production harus
memiliki secret dan database tersendiri, tetapi belum menjadi bagian dari Stage
7B.

## Batas verifikasi

Tanpa `DATABASE_URL` development yang disiapkan di mesin, koneksi, migration,
integrity constraint, dan alur API PostgreSQL belum dapat diuji end-to-end.
Jangan menyatakan database connected, migration applied, atau integration
verified sebelum uji itu benar-benar berhasil.
