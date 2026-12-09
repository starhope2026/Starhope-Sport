// Lapisan data admin: semua komunikasi ke Supabase lewat file ini.
import { sb, check, BUCKET, configured, photoUrl } from "../lib/supabase.js";

export { configured, photoUrl };

// ---------- Auth ----------
export async function getSession() {
  return check(await sb.auth.getSession()).session;
}
export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "Email atau password salah" : error.message);
}
export async function signOut() {
  await sb.auth.signOut();
}
export function onAuthChange(cb) {
  sb.auth.onAuthStateChange((_event, session) => cb(session));
}
export async function getMe() {
  const session = await getSession();
  if (!session) return null;
  const rows = check(await sb.from("staff").select("user_id,name,role").eq("user_id", session.user.id));
  return { email: session.user.email, staff: rows[0] || null };
}

// ---------- Kategori ----------
export async function listCategories() {
  return check(await sb.from("categories").select("*").order("sort").order("name"));
}
export async function addCategory(name, sort) {
  check(await sb.from("categories").insert({ name, sort }));
}
export async function updateCategory(id, patch) {
  check(await sb.from("categories").update(patch).eq("id", id));
}
export async function deleteCategory(id) {
  const { error } = await sb.from("categories").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") throw new Error("Kategori masih dipakai barang. Nonaktifkan saja.");
    throw new Error(error.message);
  }
}

// ---------- Barang ----------
export async function listProducts({ withCost }) {
  const products = check(
    await sb
      .from("products")
      .select("*, variants(id,size,sort,stock,reserved,min_stock)")
      .order("name")
  );
  if (withCost) {
    const costs = check(await sb.from("product_costs").select("product_id,cost_price"));
    const map = new Map(costs.map((c) => [c.product_id, c.cost_price]));
    products.forEach((p) => (p.cost_price = map.get(p.id) ?? null));
  }
  products.forEach((p) => p.variants.sort((a, b) => a.sort - b.sort));
  return products;
}
export async function saveProduct(payload) {
  return check(await sb.rpc("save_product", { p: payload }));
}
export async function setProductActive(id, active) {
  check(await sb.from("products").update({ active }).eq("id", id));
}
export async function deleteProduct(id) {
  const { error } = await sb.from("products").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
export async function importProducts(rows) {
  return check(await sb.rpc("import_products", { rows }));
}

// ---------- Stok ----------
export async function adjustStock(items, reason, note) {
  check(await sb.rpc("adjust_stock", { p_items: items, p_reason: reason, p_note: note || null }));
}
export async function listMovements(limit = 300) {
  return check(
    await sb
      .from("stock_movements")
      .select("id,change,reason,note,stock_after,created_at, actor:staff(name), variant:variants(size, product:products(name,code))")
      .order("created_at", { ascending: false })
      .limit(limit)
  );
}

// ---------- Foto ----------
export async function uploadPhoto(blob) {
  const path = `${crypto.randomUUID()}.jpg`;
  check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" }));
  return path;
}
export async function removePhoto(path) {
  if (path) await sb.storage.from(BUCKET).remove([path]);
}

// ---------- Pelanggan ----------
export async function listCustomers() {
  return check(
    await sb
      .from("customers")
      .select("id,name,phone,email,created_at,is_member,member_since, cart:cart_items(qty), orders(total,status)")
      .order("created_at", { ascending: false })
  );
}

export async function setMember(customerId, member) {
  check(await sb.rpc("set_member", { p_customer: customerId, p_member: member }));
}

// ---------- Pesanan ----------
export async function listOrders(limit = 300) {
  await sb.rpc("release_expired_orders").then(() => {}, () => {});
  return check(
    await sb
      .from("orders")
      .select(
        "id,code,status,price_tier,retail_total,total,delivery,recipient_name,recipient_phone,address,note,expires_at,paid_at,payment_type,stock_problem,gateway_status,created_at, customer:customers(name,phone,email,is_member), items:order_items(id,product_name,product_code,size,qty,unit_price,retail_price)"
      )
      .order("created_at", { ascending: false })
      .limit(limit)
  );
}

// ---------- Pengaturan toko ----------
export async function getSettings() {
  const rows = check(await sb.from("shop_settings").select("*"));
  return rows[0] || {};
}
export async function saveSettings(p) {
  return check(await sb.rpc("save_settings", { p }));
}

// Cek status pembayaran langsung ke Midtrans (lewat server Vercel).
export async function syncOrder(code) {
  const { data } = await sb.auth.getSession();
  const res = await fetch("/api/order-status", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token}` },
    body: JSON.stringify({ code }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Gagal (${res.status})`);
  return body;
}
