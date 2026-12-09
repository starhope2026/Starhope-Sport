// POST /api/midtrans-notify — notifikasi pembayaran dari Midtrans.
// Diisi di Midtrans Dashboard → Settings → Payment → Notification URL.
//
// Isi notifikasi TIDAK dipercaya begitu saja: status resmi selalu diambil ulang
// langsung dari Midtrans memakai Server Key kita, baru pesanan diperbarui.
// Tanda tangan tetap dicek, tapi hanya dicatat: Server Key versi baru Midtrans
// (yang dibuat dengan "Generate") bisa berbeda dari kunci penanda tangan notifikasi.
import { missingConfig, validSignature, syncOrder, send } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 200, { ok: true, info: "Starhope Midtrans notification endpoint" });
  if (missingConfig().length) return send(res, 503, { error: "not configured" });

  const n = req.body || {};
  const orderId = typeof n.order_id === "string" ? n.order_id.trim() : "";
  if (!/^[A-Za-z0-9._-]{3,60}$/.test(orderId)) return send(res, 400, { error: "invalid order_id" });
  if (!validSignature(n)) console.warn("Tanda tangan notifikasi tidak cocok (lanjut cek status resmi)", orderId);

  try {
    const r = await syncOrder(orderId);
    return send(res, 200, { ok: true, ...r });
  } catch (ex) {
    console.error("Sinkron pesanan gagal", orderId, ex.message);
    return send(res, 502, { error: "sync failed" }); // Midtrans akan mengirim ulang
  }
}
