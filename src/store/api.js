// Lapisan data toko (pelanggan). Semua komunikasi ke Supabase lewat file ini.
import { sb, check, configured, photoUrl } from "../lib/supabase.js";

export { configured, photoUrl };

// ---------- Katalog (bisa dibuka tanpa login) ----------
export async function loadCatalog() {
  // Lepas kunci stok pesanan yang lewat batas bayar, supaya stok di katalog akurat.
  await sb.rpc("release_expired_orders").then(() => {}, () => {});
  const [categories, products, settings] = await Promise.all([
    sb.from("categories").select("id,name,sort").eq("active", true).order("sort").then(check),
    sb
      .from("products")
      .select("id,code,name,team,category_id,description,photo_path,retail_price,wholesale_price,bulk_price, variants(id,size,sort,stock,reserved)")
      .eq("active", true)
      .order("name")
      .then(check),
    sb.from("shop_settings").select("member_threshold,payment_minutes,whatsapp,store_address").then(check),
  ]);
  products.forEach((p) => p.variants.sort((a, b) => a.sort - b.sort));
  return { categories, products, settings: settings[0] || {} };
}

// ---------- Akun ----------
export async function getUser() {
  const { data } = await sb.auth.getSession();
  return data.session?.user ?? null;
}
export function onAuthChange(cb) {
  sb.auth.onAuthStateChange((_e, session) => cb(session?.user ?? null));
}
export async function sendCode(email) {
  const { error } = await sb.auth.signInWithOtp({
    email,
    // Link di email kembali ke halaman toko ini (harus terdaftar sebagai Site URL di Supabase).
    options: { shouldCreateUser: true, emailRedirectTo: location.origin + "/" },
  });
  if (error) {
    if (/rate limit|security purposes/i.test(error.message)) throw new Error("Terlalu sering minta kode. Tunggu 1 menit lalu coba lagi.");
    if (/signups not allowed/i.test(error.message)) throw new Error("Pendaftaran akun baru sedang ditutup. Hubungi admin.");
    throw new Error(error.message);
  }
}
export async function verifyCode(email, token) {
  const { error } = await sb.auth.verifyOtp({ email, token, type: "email" });
  if (error) throw new Error(/expired|invalid/i.test(error.message) ? "Kode salah atau sudah kedaluwarsa." : error.message);
}
export async function signOut() {
  await sb.auth.signOut();
}
export async function getProfile() {
  const user = await getUser();
  if (!user) return null;
  const rows = check(await sb.from("customers").select("id,name,phone,email,is_member").eq("id", user.id));
  return rows[0] || null;
}
export async function saveProfile(name, phone) {
  return check(await sb.rpc("save_my_profile", { p_name: name, p_phone: phone }));
}

// ---------- Keranjang ----------
export async function getCart() {
  const rows = check(
    await sb
      .from("cart_items")
      .select("qty, variant:variants(id,size,stock,reserved, product:products(id,name,code,photo_path,retail_price,wholesale_price,active))")
      .order("added_at")
  );
  return rows.filter((r) => r.variant?.product);
}
export async function cartSet(variantId, qty, add = false) {
  return check(await sb.rpc("cart_set", { p_variant: variantId, p_qty: qty, p_add: add }));
}

// ---------- Checkout & pesanan ----------
// Pesanan dibuat di server (/api/checkout) supaya kunci rahasia Midtrans tidak pernah ada di browser.
async function postApi(path, payload) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Silakan masuk dulu");
  let res;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Koneksi terputus. Cek internet lalu coba lagi.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Gagal (${res.status})`);
  return body;
}
export const checkout = ({ delivery, address, note }) => postApi("/api/checkout", { delivery, address, note }); // { code, redirect_url }
// Cek status pembayaran langsung ke Midtrans (jaga-jaga notifikasi terlambat).
export const syncOrder = (code) => postApi("/api/order-status", { code });

const ORDER_COLS =
  "id,code,status,price_tier,retail_total,total,delivery,recipient_name,recipient_phone,address,note,expires_at,paid_at,payment_type,payment_url,stock_problem,created_at, items:order_items(id,product_name,product_code,size,qty,unit_price,retail_price)";

export async function listMyOrders() {
  await sb.rpc("release_expired_orders").then(() => {}, () => {});
  return check(await sb.from("orders").select(ORDER_COLS).order("created_at", { ascending: false }).limit(50));
}
export async function getOrder(code) {
  const rows = check(await sb.from("orders").select(ORDER_COLS).eq("code", code));
  return rows[0] || null;
}
