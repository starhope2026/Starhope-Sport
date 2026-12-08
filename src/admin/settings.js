import * as api from "@api";
import { $, esc, toast, busy, toInt } from "../lib/ui.js";

const prettyPhone = (p) => (p?.startsWith("62") ? "0" + p.slice(2) : p || "");

export async function renderSettings(main) {
  const s = await api.getSettings();
  main.innerHTML = `
    <form class="panel" id="setForm" style="max-width:560px">
      <h3>Pengaturan toko</h3>
      <label>Batas belanja untuk jadi member (Rp)
        <input name="member_threshold" inputmode="numeric" value="${s.member_threshold ?? ""}" required /></label>
      <p class="hint">Satu pesanan dengan nilai belanja (harga eceran) minimal segini langsung dapat <b>harga grosir</b>,
        dan setelah lunas pelanggan otomatis jadi <b>member</b> (selalu dapat harga grosir).</p>
      <label>Batas waktu bayar (menit)
        <input name="payment_minutes" type="number" min="15" max="1440" value="${s.payment_minutes ?? 60}" required /></label>
      <p class="hint">Selama waktu ini stok dikunci untuk pembeli. Lewat dari itu pesanan batal otomatis dan stok kembali.</p>
      <label>No. WhatsApp toko
        <input name="whatsapp" type="tel" value="${esc(prettyPhone(s.whatsapp))}" placeholder="081234567890" /></label>
      <p class="hint">Dipakai untuk tombol "Konfirmasi ke WhatsApp" setelah pelanggan selesai membayar.</p>
      <label>Alamat toko (untuk ambil di toko)
        <textarea name="store_address" rows="2">${esc(s.store_address)}</textarea></label>
      <div class="actions"><button class="btn primary" type="submit">Simpan</button></div>
    </form>`;
  $("#setForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const threshold = toInt(f.get("member_threshold"));
    if (!Number.isInteger(threshold) || threshold < 0) return toast("Batas member tidak valid", "error");
    try {
      await busy(e.submitter, () =>
        api.saveSettings({
          member_threshold: threshold,
          payment_minutes: Number(f.get("payment_minutes")),
          whatsapp: f.get("whatsapp"),
          store_address: f.get("store_address"),
        })
      );
      toast("Pengaturan tersimpan");
    } catch (ex) {
      toast(ex.message, "error");
    }
  });
}
