# Starhope-Sport

Toko online jersey grosir Starhope Sport. Rencana lengkap: dokumen "Rencana Toko Online Jersey Grosir" (5 tahap).

## Status

| Tahap | Isi | Status |
|---|---|---|
| 1. Dasar & admin | Database, login admin, menu Barang, stok per ukuran, impor Excel | ✅ berjalan — setup: [docs/SETUP.md](docs/SETUP.md) |
| 2. Pelanggan & katalog | Masuk dengan kode email (OTP HP menyusul), profil nama + no. HP, katalog dari database, keranjang di akun, menu Pelanggan di admin | ✅ kode siap — setup: [docs/SETUP-TAHAP2.md](docs/SETUP-TAHAP2.md) |
| 3. Pembayaran | Checkout, Xendit/Midtrans, konfirmasi lunas otomatis, kunci stok | ⏳ |
| 4. Proses pesanan | Tahapan kemas, resi, Pesanan saya, notifikasi admin | ⏳ |
| 5. Laporan | Penjualan, terlaris, restok, akses staf, ongkir | ⏳ |

## Isi repo

- `index.html`, `src/store/` — toko untuk pelanggan: katalog, akun, keranjang
- `admin/`, `src/admin/` — halaman admin (`/admin/`): Barang, Stok (masuk & koreksi/opname), Riwayat, Kategori, Pelanggan, Impor Excel
- `src/lib/` — koneksi Supabase & helper tampilan bersama
- `supabase/migrations/` — skema database + aturan keamanan, dijalankan berurutan di Supabase SQL Editor

### Aturan penting yang dijaga database
- Stok **hanya** berubah lewat fungsi stok, dan setiap perubahan tercatat di riwayat (siapa, kapan, alasan).
- Stok tidak bisa minus; ukuran yang masih ada stoknya tidak bisa dihapus.
- **Harga modal** disimpan terpisah dan hanya bisa dibaca pemilik — tidak pernah sampai ke pelanggan atau staf gudang.
- Keranjang tidak bisa melebihi stok yang tersedia; pelanggan hanya bisa melihat profil & keranjangnya sendiri.
- Nomor HP pelanggan disimpan dalam format `628…` dan tidak boleh dipakai dua akun.
- Impor Excel semua-atau-tidak: kalau satu baris salah, tidak ada yang tersimpan. Impor file yang sama dua kali aman.

## Pengembangan

```bash
npm install
npm run dev                 # butuh .env.local berisi VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY
npm run dev -- --mode mock  # coba dengan data tiruan, tanpa Supabase
                            # admin: email apa saja + password rahasia123
                            # toko: email apa saja + kode 123456
npm run build
```
