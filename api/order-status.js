// POST /api/order-status — cek status pembayaran satu pesanan langsung ke Midtrans.
// Dipakai halaman pesanan pelanggan & admin, untuk jaga-jaga kalau notifikasi Midtrans terlambat.
// Header: Authorization: Bearer <token login>. Body: { code }.
// Hanya pemilik pesanan atau staf yang boleh (dicek lewat aturan keamanan database).
import { missingConfig, userClient, syncOrder, send } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Metode tidak diizinkan" });
  if (missingConfig().length) return send(res, 503, { error: "Pembayaran online belum diatur" });
  const jwt = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return send(res, 401, { error: "Silakan masuk dulu" });
  const code = String(req.body?.code || "").trim();
  if (!code) return send(res, 400, { error: "Nomor pesanan kosong" });

  const { data, error } = await userClient(jwt).from("orders").select("code,status").eq("code", code).maybeSingle();
  if (error) return send(res, 401, { error: "Sesi habis, silakan masuk lagi" });
  if (!data) return send(res, 404, { error: "Pesanan tidak ditemukan" });
  if (data.status !== "menunggu_bayar") return send(res, 200, { ok: true, status: data.status });

  try {
    const r = await syncOrder(code);
    return send(res, 200, { ok: true, ...r });
  } catch (ex) {
    console.error("Cek status gagal", code, ex.message);
    return send(res, 502, { error: "Gagal menghubungi Midtrans, coba lagi sebentar." });
  }
}
