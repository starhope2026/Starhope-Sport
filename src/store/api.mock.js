// Data tiruan untuk uji tampilan toko tanpa Supabase (`vite --mode mock`).
// Kode OTP tiruan: 123456.
export const configured = true;

const delay = () => new Promise((r) => setTimeout(r, 50));
const ls = {
  get: (k, d) => JSON.parse(localStorage.getItem(k) ?? JSON.stringify(d)),
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
};
const listeners = [];
const svg = (a, b) =>
  "data:image/svg+xml," +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#eef0f3"/><path d="M60 30 L85 20 Q100 32 115 20 L140 30 L175 58 L160 85 L145 76 L145 185 L55 185 L55 76 L40 85 L25 58 Z" fill="${a}"/><rect x="88" y="40" width="24" height="145" fill="${b}"/></svg>`);

const categories = ["NRL", "AFL", "FOOTBALL PREMIUM", "FOOTBALL LOKAL", "NBA", "NBA KIDS", "FOOTBALL KIDS"].map((name, i) => ({ id: i + 1, name, sort: i + 1 }));
const v = (id, size, stock, reserved = 0) => ({ id, size, stock, reserved, sort: 0 });
const products = [
  { id: "p1", code: "NRL-BRO-25", name: "Jersey NRL Broncos Home 2025", team: "Broncos", category_id: 1, photo_path: svg("#7a1b2b", "#f2b705"), retail_price: 285000, wholesale_price: 250000, bulk_price: 230000, description: "Bahan dri-fit premium.", variants: [v("v1", "S", 4), v("v2", "M", 10), v("v3", "L", 1), v("v4", "XL", 0)] },
  { id: "p2", code: "NBA-LAL-23", name: "Jersey NBA Lakers Icon #23", team: "Lakers", category_id: 5, photo_path: svg("#552583", "#fdb927"), retail_price: 250000, wholesale_price: 220000, bulk_price: null, variants: [v("v5", "M", 6), v("v6", "L", 8, 2), v("v7", "XL", 5)] },
  { id: "p3", code: "FBK-PER-10", name: "Jersey Anak Persija Home", team: "Persija", category_id: 7, photo_path: null, retail_price: 120000, wholesale_price: null, bulk_price: null, variants: [v("v8", "6", 3), v("v9", "8", 2), v("v10", "10", 5)] },
  { id: "p4", code: "AFL-COL-01", name: "Jersey AFL Collingwood", team: "Collingwood", category_id: 2, photo_path: svg("#111", "#fff"), retail_price: 220000, wholesale_price: 200000, bulk_price: 180000, variants: [v("v11", "M", 0), v("v12", "L", 0)] },
];
const variantById = (id) => {
  for (const p of products) for (const x of p.variants) if (x.id === id) return { p, x };
  return {};
};

export const photoUrl = (path) => path || null;
export async function loadCatalog() { await delay(); return structuredClone({ categories, products }); }

const user = () => ls.get("mockUser", null);
export async function getUser() { await delay(); return user(); }
export function onAuthChange(cb) { listeners.push(cb); }
export async function sendCode(email) { await delay(); if (!/@/.test(email)) throw new Error("Email tidak valid"); }
export async function verifyCode(email, token) {
  await delay();
  if (token !== "123456") throw new Error("Kode salah atau sudah kedaluwarsa.");
  ls.set("mockUser", { id: "u-" + email, email });
  listeners.forEach((cb) => cb(user()));
}
export async function signOut() { localStorage.removeItem("mockUser"); listeners.forEach((cb) => cb(null)); }
export async function getProfile() { await delay(); return user() ? ls.get("mockProfile:" + user().id, null) : null; }
export async function saveProfile(name, phone) {
  await delay();
  let d = String(phone).replace(/\D/g, "");
  if (d.startsWith("0")) d = "62" + d.slice(1); else if (d.startsWith("8")) d = "62" + d;
  if (!/^628\d{7,12}$/.test(d)) throw new Error("Nomor HP tidak valid. Contoh: 081234567890");
  if (!name.trim()) throw new Error("Nama wajib diisi");
  const row = { id: user().id, name: name.trim(), phone: d, email: user().email };
  ls.set("mockProfile:" + user().id, row);
  return row;
}

const cart = () => ls.get("mockCart", {});
export async function getCart() {
  await delay();
  return Object.entries(cart()).map(([vid, qty]) => {
    const { p, x } = variantById(vid);
    return { qty, variant: { ...x, product: { ...p, active: true } } };
  });
}
export async function cartSet(variantId, qty, add = false) {
  await delay();
  if (!user()) throw new Error("Silakan masuk dulu");
  if (!(await getProfile())) throw new Error("Lengkapi profil (nama & nomor HP) dulu");
  const c = cart();
  const { p, x } = variantById(variantId);
  const n = add ? (c[variantId] || 0) + qty : qty;
  if (n <= 0) delete c[variantId];
  else if (n > x.stock - x.reserved) throw new Error(`Stok ${p.name} ukuran ${x.size} tinggal ${x.stock - x.reserved}`);
  else c[variantId] = n;
  ls.set("mockCart", c);
  return n;
}
