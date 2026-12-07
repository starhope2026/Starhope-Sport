import * as api from "@api";
import { $, esc, fmtDate } from "../lib/ui.js";

const waLink = (phone) => `https://wa.me/${phone}`;
const prettyPhone = (p) => (p?.startsWith("62") ? "0" + p.slice(2) : p);

export async function renderCustomers(main) {
  const rows = await api.listCustomers();
  main.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Pelanggan terdaftar</span><b>${rows.length}</b></div>
      <div class="stat"><span>Punya isi keranjang</span><b>${rows.filter((r) => r.cart?.length).length}</b></div>
    </div>
    <div class="toolbar"><input type="search" id="cq" placeholder="Cari nama, nomor HP, email…" /></div>
    <p class="hint">Jumlah pesanan & total belanja muncul setelah pembayaran aktif (tahap 3).</p>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Nama</th><th>No. HP</th><th>Email</th><th>Daftar</th><th class="num">Isi keranjang</th><th></th></tr></thead>
      <tbody id="cbody"></tbody></table></div>`;

  const draw = () => {
    const q = $("#cq").value.trim().toLowerCase();
    const list = rows.filter((r) => !q || [r.name, r.phone, prettyPhone(r.phone), r.email].some((x) => x && x.toLowerCase().includes(q)));
    $("#cbody").innerHTML =
      list
        .map(
          (r) => `<tr>
          <td><b>${esc(r.name)}</b></td>
          <td>${esc(prettyPhone(r.phone))}</td>
          <td>${esc(r.email)}</td>
          <td>${fmtDate(r.created_at)}</td>
          <td class="num">${(r.cart || []).reduce((a, c) => a + c.qty, 0)} pcs</td>
          <td><a class="btn small" href="${waLink(r.phone)}" target="_blank" rel="noopener">Chat WA</a></td></tr>`
        )
        .join("") || `<tr><td colspan="6" class="empty">${rows.length ? "Tidak ditemukan." : "Belum ada pelanggan terdaftar."}</td></tr>`;
  };
  $("#cq").addEventListener("input", draw);
  draw();
}
