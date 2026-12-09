// POST /api/midtrans-notify — notifikasi pembayaran dari Midtrans.
// Diisi di Midtrans Dashboard → Settings → Payment → Notification URL.
// Isi notifikasi diverifikasi (tanda tangan) lalu status dicek ulang langsung ke Midtrans
// sebelum pesanan ditandai lunas.
import { missingConfig, adminClient, validSignature, fetchStatus, classify, send } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 200, { ok: true, info: "Starhope Midtrans notification endpoint" });
  if (missingConfig().length) return send(res, 503, { error: "not configured" });

  const n = req.body || {};
  if (!validSignature(n)) {
    console.warn("Tanda tangan tidak valid", n.order_id);
    return send(res, 401, { error: "invalid signature" });
  }

  let st;
  try {
    st = await fetchStatus(n.order_id);
  } catch (ex) {
    console.error("Cek status gagal", n.order_id, ex.message);
    return send(res, 502, { error: "status check failed" }); // Midtrans akan mengirim ulang
  }
  if (String(st.status_code) === "404" || st.order_id !== n.order_id) {
    return send(res, 200, { ok: true, ignored: "unknown order" });
  }

  const decision = classify(st);
  const payload = {
    transaction_status: st.transaction_status, fraud_status: st.fraud_status, payment_type: st.payment_type,
    transaction_id: st.transaction_id, transaction_time: st.transaction_time, settlement_time: st.settlement_time,
    gross_amount: st.gross_amount, va_numbers: st.va_numbers, issuer: st.issuer, acquirer: st.acquirer,
  };
  const db = adminClient();
  let r = { error: null };
  if (decision === "paid") {
    r = await db.rpc("mark_order_paid", {
      p_code: st.order_id, p_amount: Math.round(Number(st.gross_amount)), p_payment_type: st.payment_type, p_payload: payload,
    });
  } else if (decision === "failed") {
    r = await db.rpc("mark_order_failed", { p_code: st.order_id, p_gateway_status: st.transaction_status, p_payload: payload });
  }

  if (r.error) {
    // Pesanan tidak ada di toko ini (mis. tes dari dashboard Midtrans) → jangan minta kirim ulang.
    if (/tidak ditemukan/i.test(r.error.message)) return send(res, 200, { ok: true, ignored: "unknown order" });
    console.error("Update pesanan gagal", st.order_id, r.error.message);
    return send(res, 500, { error: "update failed" });
  }
  if (r.data === "jumlah_tidak_sesuai") console.error("Jumlah bayar tidak cocok dengan total pesanan", st.order_id, st.gross_amount);
  return send(res, 200, { ok: true, decision, result: r.data ?? null });
}
