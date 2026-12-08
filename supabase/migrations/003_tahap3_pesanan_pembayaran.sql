-- =====================================================================
-- Starhope Sport — Tahap 3: Pesanan & Pembayaran (Midtrans)
-- Jalankan SEKALI di Supabase SQL Editor, SETELAH 001 dan 002.
--
-- Prinsip:
--   * Pesanan baru dianggap masuk setelah Midtrans mengonfirmasi LUNAS.
--   * Saat checkout stok DIKUNCI (variants.reserved) selama batas waktu bayar,
--     sehingga stok tidak pernah terjual dobel. Lunas → stok berkurang.
--     Kedaluwarsa / batal → kunci dilepas, stok kembali ke katalog.
--   * Status lunas hanya bisa diubah oleh server (Vercel) memakai kunci rahasia,
--     setelah notifikasi Midtrans diverifikasi. Pelanggan tidak bisa mengubahnya.
-- =====================================================================

-- ---------- Pengaturan toko (satu baris) ----------
create table public.shop_settings (
  id               int primary key default 1 check (id = 1),
  member_threshold int not null default 3000000 check (member_threshold >= 0), -- belanja min. untuk jadi member
  payment_minutes  int not null default 60 check (payment_minutes between 15 and 1440), -- batas waktu bayar
  whatsapp         text check (whatsapp is null or whatsapp ~ '^628[0-9]{7,12}$'),     -- WA toko
  store_address    text,                                                                -- alamat ambil di toko
  updated_at       timestamptz not null default now()
);
insert into public.shop_settings default values;

create trigger shop_settings_touch before update on public.shop_settings
  for each row execute function public.touch_updated_at();

-- ---------- Member ----------
-- Member dapat harga grosir. Otomatis jadi member setelah satu pesanan LUNAS
-- dengan nilai belanja (harga eceran) >= member_threshold. Pemilik juga bisa
-- mengatur manual dari admin.
alter table public.customers
  add column is_member boolean not null default false,
  add column member_since timestamptz;

-- ---------- Pesanan ----------
create table public.orders (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,                 -- nomor pesanan, juga order_id di Midtrans
  customer_id     uuid not null references public.customers (id) on delete restrict,
  status          text not null default 'menunggu_bayar'
                  check (status in ('menunggu_bayar', 'dibayar', 'kedaluwarsa', 'dibatalkan')),
  price_tier      text not null check (price_tier in ('eceran', 'grosir')),
  retail_total    int not null check (retail_total >= 0),  -- nilai belanja dengan harga eceran
  total           int not null check (total > 0),          -- yang dibayar pelanggan
  member_qualify  boolean not null default false,          -- lunas → pelanggan jadi member
  delivery        text not null check (delivery in ('ambil', 'kurir')),
  recipient_name  text not null,
  recipient_phone text not null,
  address         text,
  note            text,
  expires_at      timestamptz not null,
  paid_at         timestamptz,
  payment_type    text,           -- qris, bank_transfer, echannel, ...
  payment_url     text,           -- halaman bayar Midtrans (untuk "Bayar sekarang")
  stock_problem   boolean not null default false,  -- lunas tapi stok tidak cukup → perlu ditangani admin
  gateway_status  text,
  gateway_payload jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (delivery = 'ambil' or length(trim(coalesce(address, ''))) > 0)
);
create index on public.orders (customer_id, created_at desc);
create index on public.orders (status, expires_at);
create index on public.orders (created_at desc);

create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- Isi pesanan: salinan nama & harga saat dipesan (tidak berubah kalau barang diedit).
create table public.order_items (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders (id) on delete cascade,
  variant_id   uuid references public.variants (id) on delete set null,
  product_id   uuid references public.products (id) on delete set null,
  product_name text not null,
  product_code text,
  size         text not null,
  qty          int not null check (qty > 0),
  unit_price   int not null check (unit_price >= 0),  -- harga yang dibayar per pcs
  retail_price int not null check (retail_price >= 0)
);
create index on public.order_items (order_id);

-- =====================================================================
-- Fungsi
-- =====================================================================

-- Internal: lepas kunci stok pesanan yang belum dibayar.
create or replace function public._release_order(p_order uuid, p_status text)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_status text; it record;
begin
  select status into v_status from orders where id = p_order for update;
  if v_status is distinct from 'menunggu_bayar' then return false; end if;
  for it in select variant_id, sum(qty)::int qty from order_items
            where order_id = p_order and variant_id is not null group by variant_id order by variant_id loop
    update variants set reserved = greatest(reserved - it.qty, 0) where id = it.variant_id;
  end loop;
  update orders set status = p_status where id = p_order;
  return true;
end $$;

-- Lepas pesanan yang lewat batas bayar (+10 menit toleransi supaya pembayaran
-- yang sedang diproses Midtrans di detik terakhir tidak hilang).
-- Dipanggil otomatis saat katalog dibuka, saat checkout, dan dari admin.
create or replace function public.release_expired_orders()
returns int language plpgsql security definer set search_path = public as $$
declare o record; n int := 0;
begin
  for o in select id from orders
           where status = 'menunggu_bayar' and expires_at + interval '10 minutes' < now()
           order by created_at limit 200 for update skip locked loop
    if _release_order(o.id, 'kedaluwarsa') then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Checkout: ubah isi keranjang pelanggan yang login menjadi pesanan, kunci stok,
-- kosongkan keranjang. Harga dihitung di sini (bukan di browser).
create or replace function public.create_order(p_delivery text, p_address text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cust customers; v_set shop_settings; v_order orders;
  v_retail int := 0; v_total int := 0; v_tier text; v_code text; v_lines int := 0;
  it record;
begin
  if auth.uid() is null then raise exception 'Silakan masuk dulu' using errcode = '42501'; end if;
  select * into v_cust from customers where id = auth.uid();
  if not found then raise exception 'Lengkapi profil (nama & nomor HP) dulu'; end if;
  if p_delivery not in ('ambil', 'kurir') then raise exception 'Pilih cara pengambilan barang'; end if;
  if p_delivery = 'kurir' and length(trim(coalesce(p_address, ''))) < 10 then
    raise exception 'Alamat pengantaran wajib diisi lengkap';
  end if;

  perform release_expired_orders();
  if (select count(*) from orders where customer_id = v_cust.id and status = 'menunggu_bayar') >= 3 then
    raise exception 'Kamu masih punya 3 pesanan yang belum dibayar. Selesaikan atau tunggu kedaluwarsa dulu.';
  end if;

  select * into v_set from shop_settings where id = 1;

  -- Kunci baris stok (urut id supaya tidak deadlock) lalu cek ketersediaan.
  for it in select c.qty, v.id vid, v.size, v.stock, v.reserved, p.name, p.active, p.retail_price
            from cart_items c join variants v on v.id = c.variant_id join products p on p.id = v.product_id
            where c.customer_id = v_cust.id order by v.id for update of v loop
    if not it.active then raise exception '% sudah tidak dijual. Hapus dari keranjang dulu.', it.name; end if;
    if it.qty > it.stock - it.reserved then
      raise exception 'Stok % ukuran % tinggal %. Sesuaikan keranjang dulu.', it.name, it.size, greatest(it.stock - it.reserved, 0);
    end if;
    v_retail := v_retail + it.qty * it.retail_price;
    v_lines := v_lines + 1;
  end loop;
  if v_lines = 0 then raise exception 'Keranjang masih kosong'; end if;

  v_tier := case when v_cust.is_member or v_retail >= v_set.member_threshold then 'grosir' else 'eceran' end;

  loop
    v_code := 'SH' || to_char(now() at time zone 'Asia/Jakarta', 'YYMMDD') || '-'
              || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
    exit when not exists (select 1 from orders where code = v_code);
  end loop;

  insert into orders (code, customer_id, price_tier, retail_total, total, member_qualify, delivery,
                      recipient_name, recipient_phone, address, note, expires_at)
  values (v_code, v_cust.id, v_tier, v_retail, 1, v_retail >= v_set.member_threshold, p_delivery,
          v_cust.name, v_cust.phone,
          case when p_delivery = 'kurir' then trim(p_address) end,
          nullif(trim(coalesce(p_note, '')), ''),
          now() + make_interval(mins => v_set.payment_minutes))
  returning * into v_order;

  insert into order_items (order_id, variant_id, product_id, product_name, product_code, size, qty, unit_price, retail_price)
  select v_order.id, v.id, p.id, p.name, p.code, v.size, c.qty,
         case when v_tier = 'grosir' then coalesce(p.wholesale_price, p.retail_price) else p.retail_price end,
         p.retail_price
  from cart_items c join variants v on v.id = c.variant_id join products p on p.id = v.product_id
  where c.customer_id = v_cust.id;

  select sum(qty * unit_price) into v_total from order_items where order_id = v_order.id;
  if v_total <= 0 then raise exception 'Total pesanan tidak valid'; end if;
  update orders set total = v_total where id = v_order.id returning * into v_order;

  update variants v set reserved = v.reserved + c.qty
  from cart_items c where c.customer_id = v_cust.id and c.variant_id = v.id;
  delete from cart_items where customer_id = v_cust.id;

  return jsonb_build_object(
    'id', v_order.id, 'code', v_order.code, 'total', v_order.total, 'price_tier', v_order.price_tier,
    'expires_at', v_order.expires_at, 'payment_minutes', v_set.payment_minutes,
    'name', v_cust.name, 'phone', v_cust.phone, 'email', v_cust.email,
    'items', (select jsonb_agg(jsonb_build_object('id', coalesce(product_code, product_id::text), 'name', product_name,
                                                  'size', size, 'qty', qty, 'price', unit_price) order by id)
              from order_items where order_id = v_order.id));
end $$;

-- ----- Fungsi khusus server (Vercel, kunci rahasia). Tidak bisa dipanggil dari browser. -----

-- Simpan link pembayaran Midtrans.
create or replace function public.attach_payment(p_order uuid, p_url text)
returns void language sql security definer set search_path = public as $$
  update orders set payment_url = p_url where id = p_order;
$$;

-- Gagal membuat pembayaran: batalkan pesanan & kembalikan barang ke keranjang.
create or replace function public.fail_order(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_cust uuid;
begin
  select customer_id into v_cust from orders where id = p_order;
  if not _release_order(p_order, 'dibatalkan') then return; end if;
  insert into cart_items (customer_id, variant_id, qty)
  select v_cust, variant_id, sum(qty)::int from order_items
  where order_id = p_order and variant_id is not null group by variant_id
  on conflict (customer_id, variant_id) do update set qty = cart_items.qty + excluded.qty;
end $$;

-- Midtrans mengonfirmasi LUNAS. Aman dipanggil berkali-kali (notifikasi bisa dikirim ulang).
create or replace function public.mark_order_paid(p_code text, p_amount int, p_payment_type text, p_payload jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v_order orders; it record; v_problem boolean := false;
begin
  select * into v_order from orders where code = p_code for update;
  if not found then raise exception 'Pesanan % tidak ditemukan', p_code using errcode = 'P0002'; end if;
  if v_order.status = 'dibayar' then return 'dibayar'; end if;
  if p_amount <> v_order.total then
    -- Jangan diproses; dicatat supaya admin bisa cek (return, bukan error, agar catatan tersimpan).
    update orders set gateway_status = 'jumlah_tidak_sesuai', gateway_payload = p_payload where id = v_order.id;
    return 'jumlah_tidak_sesuai';
  end if;

  if v_order.status = 'menunggu_bayar' then
    -- Stok sudah dikunci: lepas kunci lalu kurangi stok fisik.
    for it in select variant_id, sum(qty)::int qty from order_items
              where order_id = v_order.id and variant_id is not null group by variant_id order by variant_id loop
      update variants set reserved = greatest(reserved - it.qty, 0) where id = it.variant_id;
      perform _apply_stock(it.variant_id, -it.qty, 'penjualan', 'Pesanan ' || v_order.code);
    end loop;
    v_problem := exists (select 1 from order_items where order_id = v_order.id and variant_id is null);
  else
    -- Dibayar setelah kunci dilepas (jarang): coba ambil stok lagi; kalau tidak cukup,
    -- tandai supaya admin menghubungi pelanggan (tukar ukuran / refund).
    begin
      for it in select variant_id, sum(qty)::int qty from order_items
                where order_id = v_order.id and variant_id is not null group by variant_id order by variant_id loop
        perform _apply_stock(it.variant_id, -it.qty, 'penjualan', 'Pesanan ' || v_order.code);
      end loop;
      v_problem := exists (select 1 from order_items where order_id = v_order.id and variant_id is null);
    exception when others then
      v_problem := true;
    end;
  end if;

  update orders set status = 'dibayar', paid_at = now(), payment_type = p_payment_type,
                    stock_problem = v_problem, gateway_status = 'settlement', gateway_payload = p_payload
  where id = v_order.id;

  if v_order.member_qualify then
    update customers set is_member = true, member_since = coalesce(member_since, now())
    where id = v_order.customer_id;
  end if;
  return 'dibayar';
end $$;

-- Midtrans: kedaluwarsa / dibatalkan / ditolak → lepas kunci stok.
create or replace function public.mark_order_failed(p_code text, p_gateway_status text, p_payload jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare v_order orders;
begin
  select * into v_order from orders where code = p_code for update;
  if not found then raise exception 'Pesanan % tidak ditemukan', p_code using errcode = 'P0002'; end if;
  if v_order.status = 'menunggu_bayar' then
    perform _release_order(v_order.id, case when p_gateway_status = 'expire' then 'kedaluwarsa' else 'dibatalkan' end);
  end if;
  update orders set gateway_status = p_gateway_status, gateway_payload = p_payload where id = v_order.id;
  return (select status from orders where id = v_order.id);
end $$;

-- ----- Admin -----

-- Pengaturan toko: hanya pemilik.
create or replace function public.save_settings(p jsonb)
returns public.shop_settings language plpgsql security definer set search_path = public as $$
declare v_row shop_settings; v_wa text;
begin
  if not is_owner() then raise exception 'Hanya pemilik yang bisa mengubah pengaturan' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p->>'whatsapp', '')), '') is not null then
    v_wa := normalize_phone(p->>'whatsapp');
    if v_wa is null then raise exception 'Nomor WhatsApp toko tidak valid. Contoh: 081234567890'; end if;
  end if;
  update shop_settings set
    member_threshold = case when p ? 'member_threshold' then (p->>'member_threshold')::int else member_threshold end,
    payment_minutes  = case when p ? 'payment_minutes' then (p->>'payment_minutes')::int else payment_minutes end,
    whatsapp         = case when p ? 'whatsapp' then v_wa else whatsapp end,
    store_address    = case when p ? 'store_address' then nullif(trim(p->>'store_address'), '') else store_address end
  where id = 1 returning * into v_row;
  return v_row;
end $$;

-- Jadikan / cabut member secara manual: hanya pemilik.
create or replace function public.set_member(p_customer uuid, p_member boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Hanya pemilik yang bisa mengatur member' using errcode = '42501'; end if;
  update customers set is_member = p_member,
                       member_since = case when p_member then coalesce(member_since, now()) end
  where id = p_customer;
end $$;

-- =====================================================================
-- Keamanan
-- =====================================================================
alter table public.shop_settings enable row level security;
alter table public.orders        enable row level security;
alter table public.order_items   enable row level security;

create policy settings_read on public.shop_settings for select to anon, authenticated using (true);

-- Pesanan: pelanggan lihat miliknya sendiri; staf lihat semua. Tidak ada tulis langsung.
create policy orders_read on public.orders for select to authenticated
  using (customer_id = auth.uid() or public.is_staff());
create policy order_items_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and (o.customer_id = auth.uid() or public.is_staff())));

grant select on public.shop_settings to anon, authenticated;
grant select on public.orders, public.order_items to authenticated;

revoke execute on function public._release_order(uuid, text) from public, anon, authenticated;
revoke execute on function public.release_expired_orders() from public;
revoke execute on function public.create_order(text, text, text) from public, anon;
revoke execute on function public.attach_payment(uuid, text) from public, anon, authenticated;
revoke execute on function public.fail_order(uuid) from public, anon, authenticated;
revoke execute on function public.mark_order_paid(text, int, text, jsonb) from public, anon, authenticated;
revoke execute on function public.mark_order_failed(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.save_settings(jsonb) from public, anon;
revoke execute on function public.set_member(uuid, boolean) from public, anon;

grant execute on function public.release_expired_orders() to anon, authenticated, service_role;
grant execute on function public.create_order(text, text, text) to authenticated;
grant execute on function public.attach_payment(uuid, text) to service_role;
grant execute on function public.fail_order(uuid) to service_role;
grant execute on function public.mark_order_paid(text, int, text, jsonb) to service_role;
grant execute on function public.mark_order_failed(text, text, jsonb) to service_role;
grant execute on function public.save_settings(jsonb) to authenticated;
grant execute on function public.set_member(uuid, boolean) to authenticated;
