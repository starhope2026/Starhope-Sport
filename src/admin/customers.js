import * as api from "@api";
import { $, esc, fmtDate, rupiah, toast, confirmDialog } from "../lib/ui.js";
import { state, go } from "./main.js";

const waLink = (phone) => `https://wa.me/${phone}`;
const prettyPhone = (p) => (p?.startsWith("62") ? "0" + p.slice(2) : p);
const paid = (r) => (r.orders || []).filter((o) => o.status === "dibayar");

export async function renderCustomers(main) {
  const rows = await api.listCustomers();
  main.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Pelanggan terdaftar</span><b>${rows.length}</b></div>
      <div class="stat"><span>Member</span><b>${rows.filter((r) => r.is_member).length}</b></div>
      <div class="stat"><span>Punya isi keranjang</span><b>${rows.filter((r) => r.cart?.length).length}</b></div>
    </div>
    <div class="toolbar"><input type="search" id="cq" placeholder="Cari nama, nomor HP, email…" />
      <select id="cm"><option value="">Semua</option><option value="1">Member saja</option><option value="0">Bukan member</option></select></div>
    <p class="hint">Member dapat harga grosir. Pelanggan otomatis jadi member setelah satu pesanan lunas dengan nilai belanja minimal batas di menu Pengaturan.${state.isOwner ? " Pemilik bisa menjadikan / mencabut member secara manual." : ""}</p>
    <div class="table-wrap"><table class="data">
      <thead><tr><th>Nama</th><th>No. HP</th><th>Email</th><th>Daftar</th><th class="num">Pesanan lunas</th><th class="num">Total belanja</th><th class="num">Keranjang</th><th></th></tr></thead>
      <tbody id="cbody"></tbody></table></div>`;

  const draw = () => {
    const q = $("#cq").value.trim().toLowerCase();
    const mf = $("#cm").value;
    const list = rows.filter(
      (r) =>
        (!mf || String(Number(r.is_member)) === mf) &&
        (!q || [r.name, r.phone, prettyPhone(r.phone), r.email].some((x) => x && x.toLowerCase().includes(q)))
    );
    $("#cbody").innerHTML =
      list
        .map(
          (r) => `<tr data-id="${r.id}">
          <td><b>${esc(r.name)}</b>${r.is_member ? ` <span class="tag member">Member</span>` : ""}</td>
          <td>${esc(prettyPhone(r.phone))}</td>
          <td>${esc(r.email)}</td>
          <td>${fmtDate(r.created_at)}</td>
          <td class="num">${paid(r).length}</td>
          <td class="num">${rupiah(paid(r).reduce((a, o) => a + o.total, 0))}</td>
          <td class="num">${(r.cart || []).reduce((a, c) => a + c.qty, 0)} pcs</td>
          <td class="row-actions"><a class="btn small" href="${waLink(r.phone)}" target="_blank" rel="noopener">Chat WA</a>
            ${state.isOwner ? `<button class="btn small ghost" data-member="${r.is_member ? 0 : 1}">${r.is_member ? "Cabut member" : "Jadikan member"}</button>` : ""}</td></tr>`
        )
        .join("") || `<tr><td colspan="8" class="empty">${rows.length ? "Tidak ditemukan." : "Belum ada pelanggan terdaftar."}</td></tr>`;
  };
  $("#cq").addEventListener("input", draw);
  $("#cm").addEventListener("change", draw);
  $("#cbody").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-member]");
    if (!b) return;
    const r = rows.find((x) => x.id === b.closest("tr").dataset.id);
    const on = b.dataset.member === "1";
    if (!(await confirmDialog(on ? `Jadikan ${r.name} member (harga grosir)?` : `Cabut status member ${r.name}?`, on ? "Jadikan member" : "Cabut"))) return;
    try {
      await api.setMember(r.id, on);
      toast(on ? "Sekarang member" : "Status member dicabut");
      go("pelanggan");
    } catch (ex) {
      toast(ex.message, "error");
    }
  });
  draw();
}
