import * as api from "@api";
import { $, esc, fmtDate, rupiah, openModal, toast, busy } from "../lib/ui.js";
import { go } from "./main.js";

const STATUS = { menunggu_bayar: "Menunggu bayar", dibayar: "Lunas", kedaluwarsa: "Kedaluwarsa", dibatalkan: "Dibatalkan" };
const PAY = { qris: "QRIS", bank_transfer: "Virtual Account", echannel: "Mandiri Bill", gopay: "GoPay", shopeepay: "ShopeePay" };
const prettyPhone = (p) => (p?.startsWith("62") ? "0" + p.slice(2) : p);
const pcs = (o) => o.items.reduce((a, i) => a + i.qty, 0);
const isToday = (iso) => iso && new Date(iso).toDateString() === new Date().toDateString();
const needsCheck = (o) => o.stock_problem || o.gateway_status === "jumlah_tidak_sesuai";

export async function renderOrders(main) {
  const rows = await api.listOrders(300);
  const paidToday = rows.filter((o) => o.status === "dibayar" && isToday(o.paid_at));
  main.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Lunas hari ini</span><b>${paidToday.length}</b></div>
      <div class="stat"><span>Omzet hari ini</span><b>${rupiah(paidToday.reduce((a, o) => a + o.total, 0))}</b></div>
      <div class="stat"><span>Menunggu bayar</span><b>${rows.filter((o) => o.status === "menunggu_bayar").length}</b></div>
      <div class="stat ${rows.some(needsCheck) ? "warn" : ""}"><span>Perlu dicek</span><b>${rows.filter(needsCheck).length}</b></div>
    </div>
    <div class="toolbar">
      <input type="search" id="oq" placeholder="Cari nomor pesanan, nama, no. HP…" />
      <select id="os">
        <option value="dibayar">Lunas</option>
        <option value="menunggu_bayar">Menunggu bayar</option>
        <option value="">Semua status</option>
        <option value="kedaluwarsa">Kedaluwarsa</option>
        <option value="dibatalkan">Dibatalkan</option>
      </select>
    </div>
    <p class="hint">Pesanan hanya masuk sebagai <b>Lunas</b> setelah Midtrans mengonfirmasi pembayaran. Tahapan kemas & kirim menyusul di tahap 4.</p>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Pesanan</th><th>Pelanggan</th><th>Ambil / Antar</th><th class="num">Pcs</th><th class="num">Total</th><th>Status</th></tr></thead>
      <tbody id="obody"></tbody></table></div>`;

  const draw = () => {
    const q = $("#oq").value.trim().toLowerCase();
    const st = $("#os").value;
    const list = rows.filter(
      (o) =>
        (!st || o.status === st) &&
        (!q || [o.code, o.recipient_name, o.recipient_phone, prettyPhone(o.recipient_phone), o.customer?.email].some((x) => x && x.toLowerCase().includes(q)))
    );
    $("#obody").innerHTML =
      list
        .map(
          (o) => `<tr class="click ${needsCheck(o) ? "row-bad" : ""}" data-id="${o.id}">
          <td><b>${esc(o.code)}</b><div class="muted">${fmtDate(o.paid_at || o.created_at)}</div></td>
          <td>${esc(o.recipient_name)}${o.customer?.is_member ? ` <span class="tag member">Member</span>` : ""}<div class="muted">${esc(prettyPhone(o.recipient_phone))}</div></td>
          <td>${o.delivery === "kurir" ? "Kurir toko" : "Ambil di toko"}</td>
          <td class="num">${pcs(o)}</td>
          <td class="num">${rupiah(o.total)}${o.price_tier === "grosir" ? `<div class="muted">harga member</div>` : ""}</td>
          <td><span class="tag st-${o.status}">${STATUS[o.status]}</span>${needsCheck(o) ? `<div class="err">⚠ perlu dicek</div>` : ""}</td></tr>`
        )
        .join("") || `<tr><td colspan="6" class="empty">${rows.length ? "Tidak ada pesanan dengan filter ini." : "Belum ada pesanan."}</td></tr>`;
  };
  $("#oq").addEventListener("input", draw);
  $("#os").addEventListener("change", draw);
  $("#obody").addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) openOrder(rows.find((o) => o.id === tr.dataset.id));
  });
  draw();
}

function openOrder(o) {
  const text = encodeURIComponent(`Halo ${o.recipient_name}, ini Starhope Sport terkait pesanan ${o.code}.`);
  const m = openModal(`Pesanan ${o.code}`, `
    ${o.stock_problem ? `<p class="error-box">Pembayaran masuk tetapi ada stok yang tidak cukup (pembayaran terlambat atau stok dikoreksi). Hubungi pelanggan untuk tukar ukuran / pengembalian dana.</p>` : ""}
    ${o.gateway_status === "jumlah_tidak_sesuai" ? `<p class="error-box">Jumlah yang dibayar tidak sama dengan total pesanan. Cek transaksi ini di dashboard Midtrans.</p>` : ""}
    <div class="grid2 od">
      <div>
        <p><span class="tag st-${o.status}">${STATUS[o.status]}</span></p>
        <p class="muted">Dibuat ${fmtDate(o.created_at)}${o.paid_at ? `<br>Dibayar ${fmtDate(o.paid_at)} · ${esc(PAY[o.payment_type] || o.payment_type || "")}` : o.status === "menunggu_bayar" ? `<br>Batas bayar ${fmtDate(o.expires_at)}` : ""}</p>
        ${o.status === "menunggu_bayar" ? `<button class="btn small" id="odSync">Cek status ke Midtrans</button>` : ""}
      </div>
      <div>
        <b>${esc(o.recipient_name)}</b>${o.customer?.is_member ? ` <span class="tag member">Member</span>` : ""}<br>
        ${esc(prettyPhone(o.recipient_phone))}<br><span class="muted">${esc(o.customer?.email)}</span><br>
        <a class="btn small" href="https://wa.me/${esc(o.recipient_phone)}?text=${text}" target="_blank" rel="noopener">Chat WA</a>
      </div>
    </div>
    <p><b>${o.delivery === "kurir" ? "Diantar kurir toko" : "Ambil di toko"}</b>${o.address ? `<br>${esc(o.address)}` : ""}</p>
    ${o.note ? `<p><b>Catatan:</b> ${esc(o.note)}</p>` : ""}
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Barang</th><th>Ukuran</th><th class="num">Qty</th><th class="num">Harga</th><th class="num">Subtotal</th></tr></thead>
      <tbody>${o.items
        .map((i) => `<tr><td>${esc(i.product_name)}<div class="muted">${esc(i.product_code)}</div></td><td>${esc(i.size)}</td><td class="num">${i.qty}</td>
          <td class="num">${rupiah(i.unit_price)}</td><td class="num">${rupiah(i.unit_price * i.qty)}</td></tr>`)
        .join("")}</tbody>
      <tfoot><tr><td colspan="4"><b>Total</b> (${pcs(o)} pcs, ${o.price_tier === "grosir" ? "harga member" : "harga eceran"})</td><td class="num"><b>${rupiah(o.total)}</b></td></tr></tfoot>
    </table></div>`, { wide: true });
  $("#odSync", m.el)?.addEventListener("click", async (e) => {
    try {
      const r = await busy(e.target, () => api.syncOrder(o.code), "Mengecek…");
      toast(r.decision === "paid" ? "Pembayaran diterima — pesanan Lunas" : r.decision === "failed" ? "Pembayaran gagal / kedaluwarsa" : "Belum dibayar");
      m.close();
      go("pesanan");
    } catch (ex) {
      toast(ex.message, "error");
    }
  });
}
