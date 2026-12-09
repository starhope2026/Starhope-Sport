# Setup Tahap 3: Checkout & Pembayaran (Midtrans)

Lakukan **setelah** PR tahap 3 di-merge. Sekitar 15 menit. Semua langkah memakai **mode Sandbox** (uji coba, tanpa uang sungguhan).

## 1. Tambah tabel pesanan

Supabase → **SQL Editor** → **New query** → tempel isi
[`supabase/migrations/003_tahap3_pesanan_pembayaran.sql`](../supabase/migrations/003_tahap3_pesanan_pembayaran.sql) → **Run**.
Hasil yang benar: *Success. No rows returned*.

## 2. Ambil kunci-kunci rahasia

⚠️ Kunci di bawah ini **rahasia**. Jangan dikirim lewat chat / WA ke siapa pun. Tempel langsung ke Vercel saja.

| Kunci | Tempat mengambil |
|---|---|
| **Server Key Midtrans** | dashboard.midtrans.com → pastikan **Environment: Sandbox** → **Settings → Access Keys** → *Server Key* (diawali `SB-Mid-server-`) |
| **Secret key Supabase** | Supabase → **Project Settings → API Keys** → bagian *Secret keys* → salin (diawali `sb_secret_`). Kalau tidak ada, pakai tab *Legacy API Keys* → **service_role** |

## 3. Masukkan ke Vercel

Vercel → project → **Settings → Environment Variables** → tambahkan 3 baris (centang semua environment):

| Name | Value |
|---|---|
| `MIDTRANS_SERVER_KEY` | Server Key Midtrans (langkah 2) |
| `MIDTRANS_IS_PRODUCTION` | `false` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key Supabase (langkah 2) |

Lalu **Deployments** → titik tiga pada deployment teratas → **Redeploy** (supaya kunci baru terbaca).

## 4. Alamat notifikasi di Midtrans

Midtrans memberi tahu toko bahwa pembeli **sudah lunas** lewat alamat ini.

dashboard.midtrans.com (Sandbox) → **Settings → Payment → Notification URL** (di beberapa tampilan: *Settings → Configuration*):

- **Payment Notification URL:** `https://ALAMAT-VERCEL-KAMU/api/midtrans-notify`
  contoh `https://starhope-sport.vercel.app/api/midtrans-notify`
- Klik **Save** / **Update**.

(Kolom *Finish / Unfinish / Error Redirect URL* boleh dikosongkan — toko sudah mengaturnya sendiri.)

## 5. Pengaturan toko

Buka `/admin/` → tab **Pengaturan** (khusus pemilik):
- **Batas belanja member**: default Rp3.000.000.
- **Batas waktu bayar**: default 60 menit.
- **No. WhatsApp toko**: untuk tombol "Konfirmasi ke WhatsApp" setelah bayar.
- **Alamat toko**: tampil di pilihan "Ambil di toko".

## 6. Coba bayar (Sandbox)

1. Buka toko → masukkan barang ke keranjang → **Checkout** → pilih *Ambil di toko* → **Bayar**.
2. Muncul halaman Midtrans. Pilih **QRIS** atau salah satu **Virtual Account**, catat nomor VA / simpan gambar QR.
3. Bayar pura-pura di **simulator.sandbox.midtrans.com** (pilih jenis yang sama, mis. *BCA Virtual Account* → tempel nomor VA → *Inquire* → *Pay*; untuk QRIS: upload / tempel QR).
4. Kembali ke toko (atau klik tombol kembali di halaman Midtrans) → status pesanan berubah jadi **Lunas ✅**.
5. Di admin → **Pesanan**: pesanan muncul sebagai Lunas. Tab **Stok/Riwayat**: stok berkurang dengan keterangan *Penjualan*.
6. Coba juga belanja ≥ Rp3 juta: total otomatis harga member, dan setelah lunas akun jadi **Member** (lihat admin → Pelanggan).
7. Coba checkout lalu **tidak** bayar: setelah batas waktu (+10 menit), pesanan jadi *Kedaluwarsa* dan stok kembali.

## Aturan yang berlaku

- Pesanan baru **masuk** setelah Midtrans mengonfirmasi lunas. Status lunas hanya bisa diubah server, setelah notifikasi diverifikasi tanda tangannya **dan** dicek ulang langsung ke Midtrans.
- Saat checkout stok **dikunci** selama batas waktu bayar → tidak ada stok terjual dobel.
- Harga dihitung database, bukan browser. Member / belanja ≥ batas member → harga grosir (kalau harga grosir barang kosong, dipakai harga eceran).
- Metode bayar: **QRIS** dan **Virtual Account** (biaya termurah). Biaya transaksi ditanggung toko.
- Pengantaran: *Ambil di toko* atau *Kurir toko* (ongkir dikonfirmasi admin via WhatsApp, belum termasuk pembayaran online).

## Pindah ke uang sungguhan (nanti)

Setelah akun Midtrans lolos verifikasi dan semua uji coba lancar:
1. Midtrans → ganti Environment ke **Production** → ambil **Server Key production** (`Mid-server-…`) → aktifkan metode QRIS & VA yang dipakai.
2. Vercel: ganti `MIDTRANS_SERVER_KEY` dengan kunci production, `MIDTRANS_IS_PRODUCTION` = `true` → Redeploy.
3. Isi **Notification URL** yang sama di Midtrans mode Production.

## Masalah umum

| Gejala | Solusi |
|---|---|
| "Pembayaran online belum diatur oleh toko" | Kunci di langkah 3 belum lengkap, atau belum Redeploy |
| "Gagal membuka halaman pembayaran" | Server Key salah / bukan Sandbox, atau `MIDTRANS_IS_PRODUCTION` tidak sesuai. Keranjang otomatis dikembalikan |
| Sudah bayar di simulator tapi status tetap "Menunggu bayar" | Klik **Cek status pembayaran** (toko) / **Cek status ke Midtrans** (admin → Pesanan → detail). Lalu cek Notification URL (langkah 4) dan log notifikasi di Midtrans → Transactions → buka transaksi |
| Pesanan bertanda "⚠ perlu dicek" | Pembayaran masuk setelah stok dilepas / dikoreksi, atau jumlah tidak cocok. Hubungi pelanggan |
