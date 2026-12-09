import * as api from "@store-api";
import { $, $$, esc, rupiah, toast, openModal, busy } from "../lib/ui.js";

const state = {
  categories: [],
  products: [],
  user: null,
  profile: null,
  cart: [],
  settings: {},
  loaded: false,
  filter: { cat: "all", q: "", sort: "name" },
};

const avail = (v) => Math.max(0, v.stock - v.reserved);
const totalAvail = (p) => p.variants.reduce((a, v) => a + avail(v), 0);
const catName = (id) => state.categories.find((c) => c.id === id)?.name || "";
const prettyPhone = (p) => (p?.startsWith("62") ? "0" + p.slice(2) : p);

// ---------- Harga & member ----------
// Member = harga grosir. Belanja >= batas member (harga eceran) langsung dapat harga grosir
// dan otomatis jadi member setelah lunas. Perhitungan final tetap di database.
const isMember = () => Boolean(state.profile?.is_member);
const threshold = () => state.settings.member_threshold ?? 3000000;
const memberPrice = (p) => p.wholesale_price ?? p.retail_price;
const priceFor = (p, tier) => (tier === "grosir" ? memberPrice(p) : p.retail_price);
const cartRetail = () => state.cart.reduce((a, c) => a + c.variant.product.retail_price * c.qty, 0);
const cartTier = () => (isMember() || cartRetail() >= threshold() ? "grosir" : "eceran");
const cartTotal = (tier = cartTier()) => state.cart.reduce((a, c) => a + priceFor(c.variant.product, tier) * c.qty, 0);
const shortRp = (n) => (n >= 1e6 && n % 1e5 === 0 ? `Rp${(n / 1e6).toLocaleString("id-ID")} juta` : rupiah(n));

const STATUS = {
  menunggu_bayar: ["Menunggu bayar", "wait"],
  dibayar: ["Lunas", "ok"],
  kedaluwarsa: ["Kedaluwarsa", "off"],
  dibatalkan: ["Dibatalkan", "off"],
};
const statusBadge = (s) => `<span class="st st-${STATUS[s]?.[1] || "off"}">${STATUS[s]?.[0] || esc(s)}</span>`;
const PAY = { qris: "QRIS", bank_transfer: "Virtual Account", echannel: "Mandiri Bill", gopay: "GoPay", shopeepay: "ShopeePay" };
const timeOf = (iso) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
const dateOf = (iso) => new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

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
  if (!state.loaded) return;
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
              ${isMember()
                ? `<div class="price">${rupiah(memberPrice(p))}</div>${p.wholesale_price ? `<div class="muted small">Harga member</div>` : ""}`
                : `<div class="price">${rupiah(p.retail_price)}</div>${p.wholesale_price ? `<div class="muted small">Member ${rupiah(p.wholesale_price)}</div>` : ""}`}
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
        ${isMember() && p.wholesale_price
          ? `<div class="price big">${rupiah(p.wholesale_price)} <small>harga member</small></div>
             <div class="tiers"><span>Eceran <s>${rupiah(p.retail_price)}</s></span></div>`
          : `<div class="price big">${rupiah(p.retail_price)} <small>eceran</small></div>
             ${p.wholesale_price
               ? `<div class="tiers"><span>Harga member <b>${rupiah(p.wholesale_price)}</b></span></div>
                  <p class="muted small">Belanja minimal ${shortRp(threshold())} langsung dapat harga member — dan otomatis jadi member untuk belanja berikutnya.</p>`
               : ""}`}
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
    ${isMember() ? `<p class="member-tag">★ Member — kamu dapat harga grosir</p>` : `<p class="muted small">Belanja minimal ${shortRp(threshold())} dalam satu pesanan untuk jadi member (harga grosir).</p>`}
    <h4 class="sub">Pesanan saya</h4>
    <div id="acOrders"><p class="muted small">Memuat…</p></div>
    <div class="actions"><button class="btn" id="acEdit">Ubah profil</button><button class="btn ghost" id="acOut">Keluar</button></div>`);
  api.listMyOrders().then((rows) => {
    $("#acOrders", m.el).innerHTML = rows.length
      ? rows.map((o) => `<button class="oi" data-code="${esc(o.code)}">
          <span><b>${esc(o.code)}</b><br><span class="muted small">${dateOf(o.created_at)} · ${o.items.reduce((a, i) => a + i.qty, 0)} pcs</span></span>
          <span class="oi-right">${statusBadge(o.status)}<b>${rupiah(o.total)}</b></span></button>`).join("")
      : `<p class="muted small">Belum ada pesanan.</p>`;
  }, (e) => ($("#acOrders", m.el).innerHTML = `<p class="err small">${esc(e.message)}</p>`));
  $("#acOrders", m.el).addEventListener("click", (e) => {
    const b = e.target.closest(".oi");
    if (!b) return;
    m.close();
    openOrder(b.dataset.code);
  });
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
  renderGrid();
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
    const tier = cartTier();
    const retail = cartRetail();
    const total = cartTotal(tier);
    const gap = threshold() - retail;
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
            <div class="muted small">Ukuran ${esc(c.variant.size)} · ${rupiah(priceFor(p, tier))}${tier === "grosir" && p.wholesale_price ? ` <s>${rupiah(p.retail_price)}</s>` : ""}</div>
            ${over ? `<div class="err small">${!p.active || a === 0 ? "Stok habis — hapus dari keranjang" : `Stok tinggal ${a} — kurangi jumlah`}</div>` : ""}
            <div class="qty small"><button type="button" data-act="dec">−</button><span>${c.qty}</span><button type="button" data-act="inc" ${c.qty >= a ? "disabled" : ""}>+</button></div>
          </div>
          <div class="ci-right"><b>${rupiah(priceFor(p, tier) * c.qty)}</b><button class="link" data-act="del">Hapus</button></div>
        </div>`;
      })
      .join("")}
      ${isMember()
        ? `<p class="member-tag">★ Harga member (grosir) diterapkan</p>`
        : gap <= 0
          ? `<p class="member-tag">🎉 Belanja ≥ ${shortRp(threshold())}: dapat harga member & otomatis jadi member setelah lunas</p>`
          : `<p class="member-hint">Tambah belanja <b>${rupiah(gap)}</b> lagi untuk dapat <b>harga member</b> (grosir).</p>`}
      ${tier === "grosir" && total < retail ? `<div class="ct-row muted"><span>Harga eceran</span><s>${rupiah(retail)}</s></div>` : ""}
      <div class="ct-total"><span>Total</span><b>${rupiah(total)}</b></div>
      ${problems ? `<p class="err small">Ada ${problems} barang yang stoknya berubah. Sesuaikan dulu sebelum checkout.</p>` : ""}
      <button class="btn primary block" id="ctCheckout" ${problems ? "disabled" : ""}>Checkout</button>
      <p class="muted small center">Bayar pakai QRIS (semua e-wallet & m-banking) atau Virtual Account bank.</p>`;
    $("#ctCheckout", el).addEventListener("click", () => {
      m.close();
      openCheckout();
    });
  };
  $("#ctBody", m.el).addEventListener("click", async (e) => {
    const act = e.target.dataset.act;
    if (e.target.disabled) return;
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

// ---------- Checkout ----------
function openCheckout() {
  const tier = cartTier();
  const total = cartTotal(tier);
  const pcs = state.cart.reduce((a, c) => a + c.qty, 0);
  const st = state.settings;
  const m = openModal("Checkout", `
    <form id="coForm">
      <div class="co-sum">
        <div class="ct-row"><span>${pcs} pcs · ${tier === "grosir" ? "harga member" : "harga eceran"}</span><b>${rupiah(total)}</b></div>
      </div>
      <label class="lbl">Barang diambil / diantar</label>
      <label class="opt"><input type="radio" name="dl" value="ambil" checked /> <span><b>Ambil di toko</b>${st.store_address ? `<br><span class="muted small">${esc(st.store_address)}</span>` : ""}</span></label>
      <label class="opt"><input type="radio" name="dl" value="kurir" /> <span><b>Diantar kurir toko</b><br><span class="muted small">Ongkir dikonfirmasi admin lewat WhatsApp</span></span></label>
      <div id="coAddrBox" hidden>
        <label class="lbl" for="coAddr">Alamat lengkap pengantaran</label>
        <textarea id="coAddr" rows="3" placeholder="Jalan, nomor, RT/RW, kelurahan, kecamatan, kota, patokan"></textarea>
      </div>
      <label class="lbl" for="coNote">Catatan (opsional)</label>
      <input id="coNote" maxlength="300" placeholder="Mis. sablon nama, jam ambil" />
      <dl class="kv small co-who"><dt>Nama</dt><dd>${esc(state.profile.name)}</dd><dt>No. HP</dt><dd>${esc(prettyPhone(state.profile.phone))}</dd></dl>
      <p class="muted small">Selesaikan pembayaran dalam <b>${st.payment_minutes || 60} menit</b>. Selama itu stok kamu kami kunci. Pesanan diproses setelah pembayaran berhasil.</p>
      <p class="err" id="coErr" hidden></p>
      <button class="btn primary block">Bayar ${rupiah(total)}</button>
      <p class="muted small center">Kamu akan diarahkan ke halaman pembayaran aman Midtrans (QRIS / Virtual Account).</p>
    </form>`);
  const box = $("#coAddrBox", m.el);
  m.el.addEventListener("change", (e) => {
    if (e.target.name === "dl") box.hidden = e.target.value !== "kurir";
  });
  $("#coForm", m.el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const delivery = $("input[name=dl]:checked", m.el).value;
    const address = $("#coAddr", m.el).value.trim();
    const err = (msg) => (($("#coErr", m.el).textContent = msg), ($("#coErr", m.el).hidden = !msg));
    if (delivery === "kurir" && address.length < 10) return err("Isi alamat pengantaran dengan lengkap.");
    err("");
    try {
      const r = await busy(e.submitter, () => api.checkout({ delivery, address, note: $("#coNote", m.el).value }), "Membuka pembayaran…");
      e.submitter.disabled = true;
      e.submitter.textContent = "Mengarahkan ke pembayaran…";
      location.href = r.redirect_url;
    } catch (ex) {
      err(ex.message);
      refreshCart().catch(() => {});
    }
  });
}

// ---------- Detail pesanan ----------
async function openOrder(code, { justPaid = false } = {}) {
  const m = openModal(`Pesanan ${code}`, `<div id="odBody"><p class="muted">Memuat…</p></div>`, { onClose: () => clearTimeout(timer) });
  let timer;
  let tries = 0;
  const wasMember = isMember();
  const draw = (o) => {
    const el = $("#odBody", m.el);
    if (!o) return (el.innerHTML = `<p class="err">Pesanan tidak ditemukan.</p>`);
    const pcs = o.items.reduce((a, i) => a + i.qty, 0);
    const wa = state.settings.whatsapp;
    const waText = encodeURIComponent(`Halo Starhope Sport, saya sudah bayar pesanan ${o.code} atas nama ${o.recipient_name} (total ${rupiah(o.total)}).`);
    const checking = o.status === "menunggu_bayar" && justPaid && tries < 15;
    let head = "";
    if (o.status === "dibayar") {
      head = `<div class="od-ok"><b>✅ Pembayaran berhasil!</b><br>Pesanan kamu sudah kami terima dan segera diproses.</div>
        ${o.stock_problem ? `<p class="err small">Ada barang yang stoknya habis saat pembayaran masuk. Admin akan menghubungi kamu untuk tukar ukuran atau pengembalian dana.</p>` : ""}
        ${wa ? `<a class="btn wa block" href="https://wa.me/${esc(wa)}?text=${waText}" target="_blank" rel="noopener">Konfirmasi ke WhatsApp toko</a>` : ""}`;
    } else if (o.status === "menunggu_bayar") {
      head = checking
        ? `<div class="od-wait"><b>⏳ Mengecek pembayaran…</b><br><span class="small">Biasanya beberapa detik. Jangan tutup halaman ini.</span></div>`
        : `<div class="od-wait"><b>Menunggu pembayaran</b><br><span class="small">Bayar sebelum pukul <b>${timeOf(o.expires_at)}</b>. Lewat dari itu pesanan batal otomatis dan stok dilepas.</span></div>
           ${o.payment_url ? `<a class="btn primary block" href="${esc(o.payment_url)}">Bayar sekarang</a>` : ""}
           <button class="btn block" id="odSync">Sudah bayar? Cek status pembayaran</button>`;
    } else if (o.status === "kedaluwarsa") {
      head = `<div class="od-off">Batas waktu pembayaran habis, pesanan dibatalkan otomatis. Silakan belanja lagi.</div>`;
    } else {
      head = `<div class="od-off">Pesanan dibatalkan.</div>`;
    }
    el.innerHTML = `${head}
      <dl class="kv small">
        <dt>Status</dt><dd>${statusBadge(o.status)}</dd>
        <dt>Tanggal</dt><dd>${dateOf(o.created_at)}</dd>
        ${o.paid_at ? `<dt>Dibayar</dt><dd>${dateOf(o.paid_at)}${o.payment_type ? ` · ${esc(PAY[o.payment_type] || o.payment_type)}` : ""}</dd>` : ""}
        <dt>Pengambilan</dt><dd>${o.delivery === "kurir" ? `Kurir toko<br><span class="muted">${esc(o.address)}</span>` : "Ambil di toko"}</dd>
        ${o.note ? `<dt>Catatan</dt><dd>${esc(o.note)}</dd>` : ""}
      </dl>
      <div class="od-items">${o.items
        .map((i) => `<div class="ct-row"><span>${esc(i.product_name)} · ${esc(i.size)} × ${i.qty}</span><span>${rupiah(i.unit_price * i.qty)}</span></div>`)
        .join("")}</div>
      <div class="ct-total"><span>Total (${pcs} pcs${o.price_tier === "grosir" ? ", harga member" : ""})</span><b>${rupiah(o.total)}</b></div>`;
    $("#odSync", el)?.addEventListener("click", async (e) => {
      try {
        await busy(e.target, () => api.syncOrder(code), "Mengecek…");
      } catch (ex) {
        return toast(ex.message, "error");
      }
      await load();
      if ($("#odSync", m.el)) toast("Pembayaran belum diterima. Kalau baru bayar, tunggu sebentar lalu cek lagi.");
    });
    if (checking) {
      tries++;
      timer = setTimeout(load, 3000);
    }
  };
  const load = async () => {
    try {
      // Sesekali tanya langsung ke Midtrans, jaga-jaga notifikasi terlambat.
      if (justPaid && tries % 3 === 1) await api.syncOrder(code).catch(() => {});
      const o = await api.getOrder(code);
      if (o?.status === "dibayar" && !wasMember) {
        state.profile = await api.getProfile();
        if (isMember()) toast("🎉 Selamat! Kamu sekarang member Starhope — harga grosir untuk belanja berikutnya.");
        updateHeader();
      }
      if (document.body.contains(m.el)) draw(o);
    } catch (ex) {
      $("#odBody", m.el).innerHTML = `<p class="err">${esc(ex.message)}</p>`;
    }
  };
  load();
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
  state.loaded = true;
  renderChips();
  renderGrid();
  state.user = user;
  if (user) {
    state.profile = await api.getProfile();
    await refreshCart();
  }
  updateHeader();
  // Kembali dari halaman bayar Midtrans: /?order=SH...
  const back = new URLSearchParams(location.search).get("order");
  if (back) history.replaceState(null, "", location.pathname);
  // Masuk lewat link di email: langsung minta lengkapi profil kalau belum ada.
  if (user && !state.profile) {
    state.profile = await profileForm(true);
    updateHeader();
  }
  if (back && state.profile) openOrder(back, { justPaid: true });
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
