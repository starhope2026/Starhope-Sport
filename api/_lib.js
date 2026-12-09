// Kode bersama untuk fungsi server Vercel (/api). File berawalan "_" bukan endpoint.
// Kunci rahasia HANYA dibaca di sini (server), tidak pernah dikirim ke browser.
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

const env = (k) => (process.env[k] || "").trim();

export const SUPABASE_URL = env("VITE_SUPABASE_URL") || env("SUPABASE_URL");
export const SUPABASE_ANON_KEY = env("VITE_SUPABASE_ANON_KEY") || env("SUPABASE_ANON_KEY");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const SERVER_KEY = env("MIDTRANS_SERVER_KEY");
const PRODUCTION = env("MIDTRANS_IS_PRODUCTION") === "true";

// QRIS + Virtual Account (biaya paling rendah). Bisa diubah lewat env MIDTRANS_PAYMENTS.
const PAYMENTS = (env("MIDTRANS_PAYMENTS") || "other_qris,bca_va,bni_va,bri_va,echannel,permata_va,cimb_va,other_va")
  .split(",").map((s) => s.trim()).filter(Boolean);

const SNAP_URL = PRODUCTION ? "https://app.midtrans.com/snap/v1/transactions" : "https://app.sandbox.midtrans.com/snap/v1/transactions";
const API_URL = PRODUCTION ? "https://api.midtrans.com" : "https://api.sandbox.midtrans.com";

export function missingConfig() {
  const miss = [];
  if (!SUPABASE_URL) miss.push("VITE_SUPABASE_URL");
  if (!SUPABASE_ANON_KEY) miss.push("VITE_SUPABASE_ANON_KEY");
  if (!SERVICE_KEY) miss.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!SERVER_KEY) miss.push("MIDTRANS_SERVER_KEY");
  return miss;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

// Koneksi atas nama pelanggan yang login (aturan keamanan database tetap berlaku).
export const userClient = (jwt) =>
  createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { ...noSession, global: { headers: { Authorization: `Bearer ${jwt}` } } });

// Koneksi server (kunci rahasia) — hanya untuk fungsi khusus server.
export const adminClient = () => createClient(SUPABASE_URL, SERVICE_KEY, noSession);

const authHeader = () => "Basic " + Buffer.from(SERVER_KEY + ":").toString("base64");

// Buat halaman bayar Midtrans Snap. Mengembalikan { token, redirect_url }.
export async function createSnap(order, finishUrl) {
  const body = {
    transaction_details: { order_id: order.code, gross_amount: order.total },
    item_details: order.items.map((it) => ({
      id: String(it.id).slice(0, 50),
      price: it.price,
      quantity: it.qty,
      name: `${it.name} (${it.size})`.slice(0, 50),
    })),
    customer_details: { first_name: order.name.slice(0, 50), email: order.email || undefined, phone: order.phone },
    enabled_payments: PAYMENTS,
    expiry: { unit: "minute", duration: order.payment_minutes },
    callbacks: { finish: finishUrl },
  };
  const res = await fetch(SNAP_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: authHeader() },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.redirect_url) {
    throw new Error(`Midtrans ${res.status}: ${(data.error_messages || []).join("; ") || "gagal membuat pembayaran"}`);
  }
  return data;
}

// Tanda tangan notifikasi Midtrans: SHA512(order_id + status_code + gross_amount + server_key).
export function validSignature(n) {
  if (!n?.order_id || !n.status_code || !n.gross_amount || !n.signature_key) return false;
  const expected = createHash("sha512").update(n.order_id + n.status_code + n.gross_amount + SERVER_KEY).digest("hex");
  return expected === String(n.signature_key).toLowerCase();
}

// Status resmi langsung dari Midtrans (tidak hanya percaya isi notifikasi).
export async function fetchStatus(orderId) {
  const res = await fetch(`${API_URL}/v2/${encodeURIComponent(orderId)}/status`, {
    headers: { Accept: "application/json", Authorization: authHeader() },
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Midtrans status HTTP ${res.status}: ${data.status_message || ""}`);
  return data;
}

// Ubah status Midtrans menjadi keputusan: "paid" | "failed" | "pending" | "other".
export function classify(st) {
  const t = st.transaction_status;
  if (t === "settlement") return "paid";
  if (t === "capture") return st.fraud_status === "accept" || !st.fraud_status ? "paid" : "pending";
  if (["expire", "cancel", "deny", "failure"].includes(t)) return "failed";
  if (t === "pending") return "pending";
  return "other";
}

// Ambil status resmi dari Midtrans lalu terapkan ke pesanan di database.
// Aman dipanggil berkali-kali. Mengembalikan { decision, result }.
export async function syncOrder(orderId) {
  const st = await fetchStatus(orderId);
  if (String(st.status_code) === "404" || st.order_id !== orderId) return { decision: "not_found", result: null };
  const decision = classify(st);
  const payload = {
    transaction_status: st.transaction_status, fraud_status: st.fraud_status, payment_type: st.payment_type,
    transaction_id: st.transaction_id, transaction_time: st.transaction_time, settlement_time: st.settlement_time,
    gross_amount: st.gross_amount, va_numbers: st.va_numbers, issuer: st.issuer, acquirer: st.acquirer,
  };
  const db = adminClient();
  let r = { data: null, error: null };
  if (decision === "paid") {
    r = await db.rpc("mark_order_paid", {
      p_code: orderId, p_amount: Math.round(Number(st.gross_amount)), p_payment_type: st.payment_type, p_payload: payload,
    });
  } else if (decision === "failed") {
    r = await db.rpc("mark_order_failed", { p_code: orderId, p_gateway_status: st.transaction_status, p_payload: payload });
  }
  if (r.error) {
    if (/tidak ditemukan/i.test(r.error.message)) return { decision: "not_found", result: null };
    throw new Error("Update pesanan gagal: " + r.error.message);
  }
  if (r.data === "jumlah_tidak_sesuai") console.error("Jumlah bayar tidak cocok dengan total pesanan", orderId, st.gross_amount);
  return { decision, result: r.data ?? null };
}

export function send(res, status, body) {
  res.status(status).setHeader("Cache-Control", "no-store").json(body);
}
