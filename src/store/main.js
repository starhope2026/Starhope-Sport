import * as api from "@store-api";
import { $, $$, esc, rupiah, toast, openModal, busy } from "../lib/ui.js";

const state = {
  categories: [],
  products: [],
  user: null,
  profile: null,
  cart: [],
  filter: { cat: "all", q: "", sort: "name" },
};

const avail = (v) => Math.max(0, v.stock - v.reserved);
const totalAvail = (p) => p.variants.reduce((a, v) => a + avail(v), 0);
const catName = (id) => state.categories.find((c) => c.id === id)?.name || "";
const prettyPhone = (p) => (p?.startsWith("62") ? "0" + p.slice(2) : p);

function photo(p, cls = "") {
  const url = api.photoUrl(p.photo_path);
  return url
    ? `<img class="${cls}" src="${esc(url)}" alt="${esc(p.name)}" loading="lazy" />`
    : `<div class="nophoto ${cls}"><span>${esc((p.team || p.name).slice(0, 2).toUpperCase())}</span></div>`;
}

// ---------- Katalog ----------
function renderChips() {
  const used = new Set(state.products.map((p) => p.category_id));
  const cats = [{ id: "all", name: "Semua" }, ...state.categories.filter((c) => used.has(c.id))];
  $("#chips").innerHTML = cats
    .map((c) => `<button class="chip ${String(state.filter.cat) === String(c.id) ? "active" : ""}" data-cat="${c.id}">${esc(c.name)}</button>`)
    .join("");
}

function renderGrid() {
  const { cat, q, sort } = state.filter;
  const s = q.trim().toLowerCase();
  let list = state.products.filter(
    (p) =>
      (cat === "all" || String(p.category_id) === String(cat)) &&
      (!s || [p.name, p.team, p.code, catName(p.category_id)].some((x) => x && x.toLowerCase().includes(s)))
  );
  if (sort === "price-asc") list = [...list].sort((a, b) => a.retail_price - b.retail_price);
  if (sort === "price-desc") list = [...list].sort((a, b) => b.retail_price - a.retail_price);

  $("#grid").innerHTML = list.length
    ? list
        .map((p) => {
          const n = totalAvail(p);
          return `<button class="card" data-id="${p.id}">
            <div class="card-art">${n === 0 ? `<span class="badge soldout">Habis</span>` : ""}${photo(p)}</div>
            <div class="card-body">
              <span class="tag">${esc(catName(p.category_id))}</span>
              <h3>${esc(p.name)}</h3>
              <div class="price">${rupiah(p.retail_price)}</div>
              ${p.wholesale_price ? `<div class="muted small">Grosir ${rupiah(p.wholesale_price)}</div>` : ""}
              <div class="sizes-mini">${p.variants.map((v) => `<span class="${avail(v) ? "" : "out"}">${esc(v.size)}</span>`).join("")}</div>
            </div>
          </button>`;
        })
        .join("")
    : `<p class="muted center">${state.products.length ? "Jersey tidak ditemukan. Coba kata kunci lain." : "Katalog sedang disiapkan. Silakan kembali lagi nanti."}</p>`;
}

// ---------- Detail produk ----------
function openProduct(id) {
  const p = state.products.find((x) => x.id === id);
  let size = null;
  const m = openModal(p.name, `
    <div class="pd">
      <div class="pd-art">${photo(p)}</div>
      <div>
        <span class="tag">${esc(catName(p.category_id))}${p.team ? " · " + esc(p.team) : ""}</span>
        <div class="price big">${rupiah(p.retail_price)} <small>eceran</small></div>
        ${p.wholesale_price || p.bulk_price
          ? `<div class="tiers">${p.wholesale_price ? `<span>Grosir <b>${rupiah(p.wholesale_price)}</b></span>` : ""}${p.bulk_price ? `<span>Partai <b>${rupiah(p.bulk_price)}</b></span>` : ""}</div>
             <p class="muted small">Harga grosir & partai berlaku sesuai jumlah pembelian. Hubungi admin untuk info minimal pembelian.</p>`
          : ""}
        ${p.description ? `<p>${esc(p.description)}</p>` : ""}
        <label class="lbl">Ukuran</label>
        <div class="sizes" id="pdSizes">${p.variants
          .map((v) => {
            const a = avail(v);
            return `<button type="button" class="size" data-id="${v.id}" ${a ? "" : "disabled"}>${esc(v.size)}<small>${a ? (a <= 3 ? `sisa ${a}` : "") : "habis"}</small></button>`;
          })
          .join("")}</div>
        <label class="lbl">Jumlah</label>
        <div class="qty"><button type="button" data-q="-1">−</button><input id="pdQty" type="number" min="1" value="1" inputmode="numeric" /><button type="button" data-q="1">+</button></div>
        <p class="err" id="pdErr" hidden></p>
        <button class="btn primary block" id="pdAdd" ${totalAvail(p) ? "" : "disabled"}>${totalAvail(p) ? "Tambah ke Keranjang" : "Stok Habis"}</button>
      </div>
    </div>`, { wide: true });

  const err = (msg) => {
    $("#pdErr", m.el).textContent = msg;
    $("#pdErr", m.el).hidden = !msg;
  };
  const qtyEl = $("#pdQty", m.el);
  const qty = () => Math.max(1, parseInt(qtyEl.value, 10) || 1);
  $("#pdSizes", m.el).addEventListener("click", (e) => {
    const b = e.target.closest(".size");
    if (!b || b.disabled) return;
    size = p.variants.find((v) => v.id === b.dataset.id);
    $$(".size", m.el).forEach((x) => x.classList.toggle("active", x === b));
    err("");
  });
  m.el.addEventListener("click", (e) => {
    const d = Number(e.target.dataset.q || 0);
    if (d) qtyEl.value = Math.max(1, qty() + d);
  });
  $("#pdAdd", m.el).addEventListener("click", async (e) => {
    if (!size) return err("Pilih ukuran dulu ya.");
    const inCart = state.cart.find((c) => c.variant.id === size.id)?.qty || 0;
    if (qty() + inCart > avail(size)) return err(`Stok ukuran ${size.size} tinggal ${avail(size)}${inCart ? ` (sudah ${inCart} di keranjang)` : ""}.`);
    const n = qty();
    const variantId = size.id;
    m.close();
    const profile = await requireCustomer();
    if (!profile) return;
    try {
      await api.cartSet(variantId, n, true);
      await refreshCart();
      toast("Ditambahkan ke keranjang ✓");
    } catch (ex) {
      toast(ex.message, "error");
    }
  });
}

// ---------- Akun ----------
// Pastikan pelanggan sudah masuk & profil lengkap. Mengembalikan profil atau null.
async function requireCustomer() {
  if (state.user && state.profile) return state.profile;
  if (!state.user) {
    const ok = await loginFlow();
    if (!ok) return null;
  }
  if (!state.profile) state.profile = await profileForm(true);
  updateHeader();
  return state.profile;
}

function loginFlow() {
  return new Promise((resolve) => {
    let done = false;
    let timer;
    const m = openModal("Masuk / Daftar", `
      <form id="lgEmail">
        <p>Masukkan email kamu. Kami kirim <b>kode / link masuk</b> ke email tersebut — tidak perlu password.</p>
        <label class="lbl" for="lgE">Email</label>
        <input id="lgE" type="email" required autocomplete="email" placeholder="nama@email.com" />
        <p class="err" id="lgErr1" hidden></p>
        <button class="btn primary block">Kirim kode</button>
      </form>
      <form id="lgCode" hidden>
        <p>Email sudah dikirim ke <b id="lgTo"></b> (cek juga folder spam). Masukkan <b>kode</b> dari email di bawah, <b>atau</b> cukup klik <b>link</b> di email itu.</p>
        <label class="lbl" for="lgC">Kode</label>
        <input id="lgC" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456" />
        <p class="err" id="lgErr2" hidden></p>
        <button class="btn primary block">Masuk</button>
        <div class="row-between"><button type="button" class="link" id="lgBack">Ganti email</button><button type="button" class="link" id="lgResend" disabled>Kirim ulang</button></div>
      </form>`, { onClose: () => !done && (clearInterval(timer), resolve(false)) });

    let email = "";
    const cooldown = () => {
      let s = 60;
      const b = $("#lgResend", m.el);
      b.disabled = true;
      clearInterval(timer);
      timer = setInterval(() => {
        s -= 1;
        b.textContent = s > 0 ? `Kirim ulang (${s})` : "Kirim ulang";
        if (s <= 0) (b.disabled = false), clearInterval(timer);
      }, 1000);
    };
    const showErr = (id, msg) => {
      $(id, m.el).textContent = msg;
      $(id, m.el).hidden = !msg;
    };

    $("#lgEmail", m.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      email = $("#lgE", m.el).value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr("#lgErr1", "Email tidak valid.");
      showErr("#lgErr1", "");
      try {
        await busy(e.submitter, () => api.sendCode(email), "Mengirim…");
        $("#lgTo", m.el).textContent = email;
        $("#lgEmail", m.el).hidden = true;
        $("#lgCode", m.el).hidden = false;
        $("#lgC", m.el).focus();
        cooldown();
      } catch (ex) {
        showErr("#lgErr1", ex.message);
      }
    });
    $("#lgCode", m.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = $("#lgC", m.el).value.replace(/\D/g, "");
      if (code.length < 6) return showErr("#lgErr2", "Masukkan kode dari email.");
      try {
        await busy(e.submitter, () => api.verifyCode(email, code), "Memeriksa…");
        state.user = await api.getUser();
        state.profile = await api.getProfile();
        await refreshCart();
        updateHeader();
        done = true;
        clearInterval(timer);
        m.close();
        resolve(true);
      } catch (ex) {
        showErr("#lgErr2", ex.message);
      }
    });
    $("#lgBack", m.el).addEventListener("click", () => {
      $("#lgCode", m.el).hidden = true;
      $("#lgEmail", m.el).hidden = false;
    });
    $("#lgResend", m.el).addEventListener("click", async () => {
      try {
        await api.sendCode(email);
        toast("Kode baru sudah dikirim");
        cooldown();
      } catch (ex) {
        showErr("#lgErr2", ex.message);
      }
    });
  });
}

function profileForm(isNew) {
  return new Promise((resolve) => {
    let done = false;
    const p = state.profile || {};
    const m = openModal(isNew ? "Lengkapi Profil" : "Ubah Profil", `
      <form id="pfForm">
        ${isNew ? "<p>Satu langkah lagi: isi nama dan nomor HP / WhatsApp untuk pengiriman & konfirmasi pesanan.</p>" : ""}
        <label class="lbl" for="pfN">Nama lengkap</label><input id="pfN" required value="${esc(p.name)}" autocomplete="name" />
        <label class="lbl" for="pfP">No. HP / WhatsApp</label><input id="pfP" type="tel" required value="${esc(prettyPhone(p.phone))}" placeholder="081234567890" autocomplete="tel" />
        <p class="err" id="pfErr" hidden></p>
        <button class="btn primary block">Simpan</button>
      </form>`, { onClose: () => !done && resolve(state.profile || null) });
    $("#pfForm", m.el).addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const row = await busy(e.submitter, () => api.saveProfile($("#pfN", m.el).value, $("#pfP", m.el).value));
        state.profile = row;
        done = true;
        m.close();
        updateHeader();
        toast("Profil tersimpan");
        resolve(row);
      } catch (ex) {
        $("#pfErr", m.el).textContent = ex.message;
        $("#pfErr", m.el).hidden = false;
      }
    });
  });
}

function openAccount() {
  if (!state.user) return requireCustomer();
  if (!state.profile) return requireCustomer();
  const p = state.profile;
  const m = openModal("Akun Saya", `
    <dl class="kv"><dt>Nama</dt><dd>${esc(p.name)}</dd><dt>No. HP</dt><dd>${esc(prettyPhone(p.phone))}</dd><dt>Email</dt><dd>${esc(state.user.email)}</dd></dl>
    <p class="muted small">Riwayat & status pesanan akan tampil di sini setelah pembayaran online aktif.</p>
    <div class="actions"><button class="btn" id="acEdit">Ubah profil</button><button class="btn ghost" id="acOut">Keluar</button></div>`);
  $("#acEdit", m.el).addEventListener("click", () => {
    m.close();
    profileForm(false);
  });
  $("#acOut", m.el).addEventListener("click", async () => {
    await api.signOut();
    state.user = null;
    state.profile = null;
    state.cart = [];
    m.close();
    updateHeader();
    toast("Kamu sudah keluar");
  });
}

function updateHeader() {
  $("#accountBtn").textContent = state.profile ? `Hai, ${state.profile.name.split(" ")[0]}` : state.user ? "Lengkapi profil" : "Masuk";
  $("#cartCount").textContent = state.cart.reduce((a, c) => a + c.qty, 0);
}

// ---------- Keranjang ----------
async function refreshCart() {
  state.cart = state.user && state.profile ? await api.getCart() : [];
  updateHeader();
}

function openCart() {
  const m = openModal("Keranjang", `<div id="ctBody"></div>`, { drawer: true });
  const draw = () => {
    const el = $("#ctBody", m.el);
    if (!state.user || !state.profile) {
      el.innerHTML = `<p class="muted center">Masuk dulu untuk melihat keranjang kamu.</p><button class="btn primary block" id="ctLogin">Masuk / Daftar</button>`;
      $("#ctLogin", el).addEventListener("click", async () => {
        m.close();
        if (await requireCustomer()) openCart();
      });
      return;
    }
    if (!state.cart.length) {
      el.innerHTML = `<p class="muted center">Keranjang masih kosong.</p>`;
      return;
    }
    let problems = 0;
    const subtotal = state.cart.reduce((a, c) => a + c.variant.product.retail_price * c.qty, 0);
    el.innerHTML = `${state.cart
      .map((c) => {
        const p = c.variant.product;
        const a = avail(c.variant);
        const over = !p.active || c.qty > a;
        if (over) problems++;
        return `<div class="ci" data-id="${c.variant.id}">
          <div class="ci-art">${photo(p)}</div>
          <div class="ci-info">
            <b>${esc(p.name)}</b>
            <div class="muted small">Ukuran ${esc(c.variant.size)} · ${rupiah(p.retail_price)}</div>
            ${over ? `<div class="err small">${!p.active || a === 0 ? "Stok habis — hapus dari keranjang" : `Stok tinggal ${a} — kurangi jumlah`}</div>` : ""}
            <div class="qty small"><button type="button" data-act="dec">−</button><span>${c.qty}</span><button type="button" data-act="inc" ${c.qty >= a ? "disabled" : ""}>+</button></div>
          </div>
          <div class="ci-right"><b>${rupiah(p.retail_price * c.qty)}</b><button class="link" data-act="del">Hapus</button></div>
        </div>`;
      })
      .join("")}
      <div class="ct-total"><span>Subtotal (harga eceran)</span><b>${rupiah(subtotal)}</b></div>
      ${problems ? `<p class="err small">Ada ${problems} barang yang stoknya berubah. Sesuaikan dulu sebelum checkout.</p>` : ""}
      <button class="btn primary block" disabled>Checkout</button>
      <p class="muted small center">Pembayaran online (QRIS, transfer bank, e-wallet) segera hadir. Keranjang kamu tetap tersimpan.</p>`;
  };
  $("#ctBody", m.el).addEventListener("click", async (e) => {
    const act = e.target.dataset.act;
    const row = e.target.closest(".ci");
    if (!act || !row) return;
    const c = state.cart.find((x) => x.variant.id === row.dataset.id);
    const next = act === "inc" ? c.qty + 1 : act === "dec" ? Math.min(c.qty - 1, avail(c.variant)) : 0;
    e.target.disabled = true;
    try {
      await api.cartSet(c.variant.id, Math.max(0, next));
    } catch (ex) {
      toast(ex.message, "error");
    }
    await refreshCart();
    draw();
  });
  draw();
  // Stok bisa berubah sejak halaman dibuka: ambil ulang supaya peringatan akurat.
  if (state.profile) refreshCart().then(draw).catch(() => {});
}

// ---------- Mulai ----------
async function start() {
  $("#year").textContent = new Date().getFullYear();
  if (!api.configured) {
    $("#grid").innerHTML = `<p class="muted center">Toko belum tersambung ke database.</p>`;
    return;
  }
  $("#chips").addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    state.filter.cat = c.dataset.cat;
    renderChips();
    renderGrid();
  });
  $("#search").addEventListener("input", (e) => ((state.filter.q = e.target.value), renderGrid()));
  $("#sort").addEventListener("change", (e) => ((state.filter.sort = e.target.value), renderGrid()));
  $("#grid").addEventListener("click", (e) => {
    const card = e.target.closest(".card");
    if (card) openProduct(card.dataset.id);
  });
  $("#accountBtn").addEventListener("click", openAccount);
  $("#cartBtn").addEventListener("click", openCart);

  const [catalog, user] = await Promise.all([api.loadCatalog(), api.getUser()]);
  Object.assign(state, catalog);
  renderChips();
  renderGrid();
  state.user = user;
  if (user) {
    state.profile = await api.getProfile();
    await refreshCart();
  }
  updateHeader();
  // Masuk lewat link di email: langsung minta lengkapi profil kalau belum ada.
  if (user && !state.profile) {
    state.profile = await profileForm(true);
    updateHeader();
  }
  // Login dari tab lain (mis. klik link email) → perbarui tampilan tab ini.
  api.onAuthChange(async (u) => {
    if ((u?.id || null) === (state.user?.id || null)) return;
    state.user = u;
    state.profile = u ? await api.getProfile() : null;
    await refreshCart();
  });
}

start().catch((e) => {
  $("#grid").innerHTML = `<p class="muted center">Gagal memuat katalog: ${esc(e.message)}</p>`;
});
