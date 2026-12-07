-- =====================================================================
-- Starhope Sport — Tahap 2: Pelanggan & Keranjang
-- Jalankan SEKALI di Supabase SQL Editor, SETELAH 001 sudah dijalankan.
-- =====================================================================

-- ---------- Pelanggan ----------
-- Satu baris per akun pelanggan. Login lewat kode email (nanti bisa OTP HP);
-- nomor HP wajib diisi dan unik, sama seperti aplikasi lama.
create table public.customers (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (length(trim(name)) > 0),
  phone      text not null unique check (phone ~ '^628[0-9]{7,12}$'),  -- format 628xxxxxxxxx
  email      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

-- ---------- Keranjang ----------
create table public.cart_items (
  customer_id uuid not null references public.customers (id) on delete cascade,
  variant_id  uuid not null references public.variants (id) on delete cascade,
  qty         int not null check (qty > 0),
  added_at    timestamptz not null default now(),
  primary key (customer_id, variant_id)
);

-- ---------- Fungsi ----------

-- Ubah nomor HP Indonesia ke format 628xxxxxxxxx. NULL kalau tidak valid.
create or replace function public.normalize_phone(p text)
returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  if d like '0%' then d := '62' || substr(d, 2);
  elsif d like '8%' then d := '62' || d;
  end if;
  if d ~ '^628[0-9]{7,12}$' then return d; end if;
  return null;
end $$;

-- Simpan / perbarui profil pelanggan yang sedang login.
create or replace function public.save_my_profile(p_name text, p_phone text)
returns public.customers language plpgsql security definer set search_path = public as $$
declare v_phone text := normalize_phone(p_phone); v_row customers;
begin
  if auth.uid() is null then raise exception 'Silakan masuk dulu' using errcode = '42501'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Nama wajib diisi'; end if;
  if v_phone is null then raise exception 'Nomor HP tidak valid. Contoh: 081234567890'; end if;
  if exists (select 1 from customers where phone = v_phone and id <> auth.uid()) then
    raise exception 'Nomor HP ini sudah dipakai akun lain. Hubungi admin kalau ini nomor kamu.';
  end if;

  insert into customers (id, name, phone, email)
  values (auth.uid(), trim(p_name), v_phone, (select email from auth.users where id = auth.uid()))
  on conflict (id) do update set name = excluded.name, phone = excluded.phone, email = excluded.email
  returning * into v_row;
  return v_row;
end $$;

-- Atur jumlah satu ukuran di keranjang (0 = hapus). p_add = true → ditambahkan
-- ke jumlah yang sudah ada. Jumlah tidak boleh melebihi stok yang bisa dibeli.
create or replace function public.cart_set(p_variant uuid, p_qty int, p_add boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_avail int; v_active boolean; v_size text; v_name text; v_cur int; v_new int;
begin
  if auth.uid() is null then raise exception 'Silakan masuk dulu' using errcode = '42501'; end if;
  if not exists (select 1 from customers where id = auth.uid()) then
    raise exception 'Lengkapi profil (nama & nomor HP) dulu';
  end if;

  select v.stock - v.reserved, p.active, v.size, p.name into v_avail, v_active, v_size, v_name
  from variants v join products p on p.id = v.product_id where v.id = p_variant;
  if not found or not v_active then raise exception 'Barang tidak tersedia'; end if;

  select qty into v_cur from cart_items where customer_id = auth.uid() and variant_id = p_variant;
  v_new := case when p_add then coalesce(v_cur, 0) + p_qty else p_qty end;

  if v_new <= 0 then
    delete from cart_items where customer_id = auth.uid() and variant_id = p_variant;
    return 0;
  end if;
  if v_new > v_avail then
    raise exception 'Stok % ukuran % tinggal %', v_name, v_size, greatest(v_avail, 0);
  end if;

  insert into cart_items (customer_id, variant_id, qty) values (auth.uid(), p_variant, v_new)
  on conflict (customer_id, variant_id) do update set qty = excluded.qty;
  return v_new;
end $$;

-- ---------- Keamanan ----------
alter table public.customers  enable row level security;
alter table public.cart_items enable row level security;

-- Pelanggan lihat profil sendiri; staf lihat semua (menu Pelanggan).
create policy customers_read on public.customers for select to authenticated
  using (id = auth.uid() or public.is_staff());

-- Keranjang: hanya pemiliknya (staf boleh lihat untuk bantu pelanggan).
create policy cart_read on public.cart_items for select to authenticated
  using (customer_id = auth.uid() or public.is_staff());

grant select on public.customers, public.cart_items to authenticated;

revoke execute on function public.save_my_profile(text, text) from public, anon;
revoke execute on function public.cart_set(uuid, int, boolean) from public, anon;
grant execute on function public.save_my_profile(text, text) to authenticated;
grant execute on function public.cart_set(uuid, int, boolean) to authenticated;
grant execute on function public.normalize_phone(text) to anon, authenticated;
