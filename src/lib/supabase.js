// Satu koneksi Supabase untuk toko dan admin.
import { createClient } from "@supabase/supabase-js";

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const configured = Boolean(URL && KEY);
export const sb = configured ? createClient(URL, KEY) : null;

export const BUCKET = "product-photos";

export function check({ data, error }) {
  if (error) throw new Error(error.message || "Terjadi kesalahan");
  return data;
}

export function photoUrl(path) {
  return path && sb ? sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null;
}
