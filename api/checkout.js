// POST /api/checkout — buat pesanan dari keranjang pelanggan + halaman bayar Midtrans.
// Header: Authorization: Bearer <token login pelanggan>. Body: { delivery, address, note }.
import { missingConfig, userClient, adminClient, createSnap, send } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Metode tidak diizinkan" });
  const miss = missingConfig();
  if (miss.length) {
    console.error("Konfigurasi kurang:", miss.join(", "));
    return send(res, 503, { error: "Pembayaran online belum diatur oleh toko. Coba lagi nanti atau hubungi admin." });
  }
  const jwt = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return send(res, 401, { error: "Silakan masuk dulu" });

  const { delivery, address = null, note = null } = req.body || {};
  const db = userClient(jwt);

  // 1. Pesanan dibuat oleh database: cek stok, hitung harga, kunci stok, kosongkan keranjang.
  const { data: order, error } = await db.rpc("create_order", { p_delivery: delivery, p_address: address, p_note: note });
  if (error) {
    const status = /JWT|masuk dulu/i.test(error.message) ? 401 : 400;
    return send(res, status, { error: /JWT/i.test(error.message) ? "Sesi habis, silakan masuk lagi" : error.message });
  }

  // 2. Halaman bayar Midtrans. Kalau gagal: batalkan pesanan & kembalikan ke keranjang.
  const origin = req.headers.origin || `https://${req.headers.host}`;
  const admin = adminClient();
  try {
    const snap = await createSnap(order, `${origin}/?order=${encodeURIComponent(order.code)}`);
    const { error: e2 } = await admin.rpc("attach_payment", { p_order: order.id, p_url: snap.redirect_url });
    if (e2) console.error("attach_payment", order.code, e2.message);
    return send(res, 200, { code: order.code, redirect_url: snap.redirect_url });
  } catch (ex) {
    console.error("Snap gagal", order.code, ex.message);
    const { error: e3 } = await admin.rpc("fail_order", { p_order: order.id });
    if (e3) console.error("fail_order", order.code, e3.message);
    return send(res, 502, { error: "Gagal membuka halaman pembayaran. Keranjang kamu dikembalikan, silakan coba lagi." });
  }
}
