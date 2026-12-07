# Setup Tahap 2: Pelanggan & Katalog

Lakukan **setelah** PR tahap 2 di-merge (Vercel otomatis deploy ulang). Sekitar 10 menit.

## 1. Tambah tabel pelanggan & keranjang

Supabase → **SQL Editor** → **New query** → tempel isi
[`supabase/migrations/002_tahap2_pelanggan_keranjang.sql`](../supabase/migrations/002_tahap2_pelanggan_keranjang.sql) → **Run**.
Hasil yang benar: *Success. No rows returned*.

## 2. Buka lagi pendaftaran akun

Di tahap 1 pendaftaran kita matikan. Sekarang pelanggan perlu bisa membuat akun sendiri:

**Authentication → Sign In / Providers → Allow new users to sign up → nyalakan → Save.**

Aman: akun baru **tidak** otomatis jadi admin. Hanya akun yang ada di tabel `staff` yang bisa membuka `/admin/`.

## 3. (Setelah SMTP sendiri terpasang) Ubah email agar berisi KODE

Selama masih memakai pengirim email **bawaan** Supabase, template email terkunci dan email berisi **link "Log In"**.
Itu sudah bisa dipakai: pelanggan cukup klik link tersebut dan otomatis masuk (pastikan langkah 4 sudah diisi).
Langkah ini dikerjakan setelah bagian **SMTP** di bawah selesai, supaya email berisi kode 6 angka.

**Authentication → Emails** (atau **Email Templates**). Ubah **dua** template: **Magic Link** dan **Confirm signup**.

- **Subject:** `Kode masuk Starhope Sport`
- **Body** (hapus isi lama, tempel ini):

```html
<h2>Kode masuk Starhope Sport</h2>
<p>Masukkan kode berikut di halaman toko:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
<p>Kode berlaku 1 jam. Abaikan email ini kalau kamu tidak sedang masuk ke Starhope Sport.</p>
```

Klik **Save** di masing-masing template.

## 4. Isi alamat website

**Authentication → URL Configuration → Site URL** → isi alamat Vercel kamu, contoh
`https://starhope-sport.vercel.app` → **Save**.

## 5. Coba sebagai pelanggan

1. Buka alamat toko (tanpa `/admin/`) — barang dari admin harus tampil.
2. Klik barang → pilih ukuran → **Tambah ke Keranjang** → masukkan email → cek kode di email → isi nama & no. HP.
3. Buka **Keranjang** — barang ada. Buka dari HP lain / browser lain dengan email yang sama — keranjang tetap ada.
4. Di admin → tab **Pelanggan** — akun tadi muncul.

## Penting sebelum toko dibuka untuk umum: email sendiri (SMTP)

Pengirim email bawaan Supabase hanya untuk uji coba: jumlahnya sangat dibatasi (beberapa email per jam)
dan bisa hanya terkirim ke email anggota tim Supabase kamu. Untuk pelanggan sungguhan, sambungkan
pengirim email sendiri di **Project Settings → Authentication → SMTP Settings** (atau **Authentication → Emails → SMTP**).
Pilihan gratis/murah: Gmail (dengan *App Password*, ±500 email/hari), Brevo, atau Resend (butuh domain sendiri).
Ini akan dipandu terpisah saat toko siap dibuka.

## Masalah umum

| Gejala | Solusi |
|---|---|
| "Pendaftaran akun baru sedang ditutup" | Langkah 2 belum dinyalakan |
| Email berisi link, bukan kode | Langkah 3: kedua template harus memuat `{{ .Token }}` |
| "Terlalu sering minta kode" | Tunggu 1 menit; batas pengirim bawaan Supabase sangat kecil (lihat bagian SMTP) |
| Email tidak datang | Cek folder spam; pengirim bawaan Supabase mungkin hanya mengirim ke email anggota tim |
| Katalog kosong | Pastikan barang di admin berstatus Aktif dan sudah ada ukurannya |
