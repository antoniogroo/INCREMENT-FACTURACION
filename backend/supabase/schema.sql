-- Folia · almacenamiento en Supabase
-- Ejecuta este script en Supabase → SQL Editor. Cada usuario de Supabase Auth solo ve y modifica sus propios documentos.

create table if not exists public.folia_docs (
  owner      uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  acct       text        not null default '',
  coll       text        not null default '',
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

create index if not exists folia_docs_owner_acct_coll on public.folia_docs (owner, acct, coll);

create or replace function public.folia_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists folia_docs_touch on public.folia_docs;
create trigger folia_docs_touch before update on public.folia_docs
  for each row execute function public.folia_touch();

alter table public.folia_docs enable row level security;

drop policy if exists "folia: leer lo propio" on public.folia_docs;
drop policy if exists "folia: crear lo propio" on public.folia_docs;
drop policy if exists "folia: editar lo propio" on public.folia_docs;
drop policy if exists "folia: borrar lo propio" on public.folia_docs;

create policy "folia: leer lo propio"   on public.folia_docs for select to authenticated using (owner = auth.uid());
create policy "folia: crear lo propio"  on public.folia_docs for insert to authenticated with check (owner = auth.uid());
create policy "folia: editar lo propio" on public.folia_docs for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "folia: borrar lo propio" on public.folia_docs for delete to authenticated using (owner = auth.uid());

-- =====================================================================
-- Timbrado real (función supabase/functions/pac)
-- El CSD (.cer, .key y contraseña) vive solo en la bóveda del PAC: aquí se guardan metadatos.
-- Estas tablas solo las escribe la función con la service_role; cada usuario puede LEER lo suyo.
-- =====================================================================
create table if not exists public.folia_csd (
  owner          uuid        not null references auth.users (id) on delete cascade,
  rfc            text        not null,
  ambiente       text        not null check (ambiente in ('pruebas', 'produccion')),
  no_certificado text        not null,
  vence          timestamptz,
  nombre         text,
  cargado        timestamptz not null default now(),
  primary key (owner, rfc, ambiente)
);
alter table public.folia_csd enable row level security;
drop policy if exists "folia_csd: leer lo propio" on public.folia_csd;
create policy "folia_csd: leer lo propio" on public.folia_csd for select to authenticated using (owner = auth.uid());

create table if not exists public.folia_timbres (
  pac_id   text        primary key,
  owner    uuid        not null references auth.users (id) on delete cascade,
  rfc      text        not null,
  ambiente text        not null,
  uuid     text        not null default '',
  estado   text        not null default 'Vigente',
  creado   timestamptz not null default now()
);
create index if not exists folia_timbres_owner on public.folia_timbres (owner, creado desc);
alter table public.folia_timbres enable row level security;
drop policy if exists "folia_timbres: leer lo propio" on public.folia_timbres;
create policy "folia_timbres: leer lo propio" on public.folia_timbres for select to authenticated using (owner = auth.uid());

-- Sin políticas de insert/update/delete: desde el navegador nadie puede escribir en estas tablas.
revoke insert, update, delete on public.folia_csd, public.folia_timbres from anon, authenticated;

-- Organizaciones de Facturapi (una por RFC). Solo la función las lee y escribe: sin políticas RLS y sin permisos
-- para anon/authenticated. La llave Live va cifrada con AES-GCM (secreto FOLIA_CIFRADO de la función).
create table if not exists public.folia_pac_orgs (
  proveedor   text        not null,
  rfc         text        not null,
  org_id      text        not null,
  llave_live  text,
  actualizado timestamptz not null default now(),
  primary key (proveedor, rfc)
);
alter table public.folia_pac_orgs enable row level security;
revoke all on public.folia_pac_orgs from anon, authenticated;

-- e.firma (FIEL) para la descarga masiva del SAT. Como el CSD: la llave vive solo en el PAC; aquí, metadatos.
create table if not exists public.folia_fiel (
  owner          uuid        not null references auth.users (id) on delete cascade,
  rfc            text        not null,
  no_certificado text        not null,
  vence          timestamptz,
  nombre         text,
  cargado        timestamptz not null default now(),
  primary key (owner, rfc)
);
alter table public.folia_fiel enable row level security;
drop policy if exists "folia_fiel: leer lo propio" on public.folia_fiel;
create policy "folia_fiel: leer lo propio" on public.folia_fiel for select to authenticated using (owner = auth.uid());
revoke insert, update, delete on public.folia_fiel from anon, authenticated;

-- =====================================================================
-- Función "servicios" (supabase/functions/servicios): portal de autofacturación y uso de IA.
-- Solo la función las lee y escribe (service_role); el navegador no tiene acceso directo.
-- =====================================================================
create table if not exists public.folia_portales (
  owner  uuid primary key references auth.users (id) on delete cascade,
  codigo text unique not null,
  nombre text not null
);
create table if not exists public.folia_solicitudes (
  id     text primary key,
  owner  uuid not null references auth.users (id) on delete cascade,
  ticket text not null,
  data   jsonb not null,
  creada timestamptz not null default now(),
  unique (owner, ticket)
);
create index if not exists folia_solicitudes_owner on public.folia_solicitudes (owner, creada desc);
create table if not exists public.folia_ia_uso (
  owner uuid not null references auth.users (id) on delete cascade,
  dia   date not null,
  n     integer not null default 0,
  primary key (owner, dia)
);
-- Un portal por empresa (emisor de la página). emisor '' es el portal de antes de separar por empresa;
-- desde Autofacturación se le pasa a una empresa conservando su enlace. Seguro de ejecutar más de una vez.
alter table public.folia_portales add column if not exists emisor text not null default '';
do $$ begin
  if not exists (select 1 from information_schema.key_column_usage where table_schema = 'public' and table_name = 'folia_portales'
                 and constraint_name = 'folia_portales_pkey' and column_name = 'emisor') then
    alter table public.folia_portales drop constraint if exists folia_portales_pkey;
    alter table public.folia_portales add primary key (owner, emisor);
  end if;
end $$;
alter table public.folia_solicitudes add column if not exists emisor text not null default '';
alter table public.folia_solicitudes drop constraint if exists folia_solicitudes_owner_ticket_key;
create unique index if not exists folia_solicitudes_owner_emisor_ticket on public.folia_solicitudes (owner, emisor, ticket);
drop index if exists public.folia_solicitudes_owner;
create index if not exists folia_solicitudes_owner_emisor on public.folia_solicitudes (owner, emisor, creada desc);
alter table public.folia_portales enable row level security;
alter table public.folia_solicitudes enable row level security;
alter table public.folia_ia_uso enable row level security;
revoke all on public.folia_portales, public.folia_solicitudes, public.folia_ia_uso from anon, authenticated;

-- Cuenta una consulta de IA del día y devuelve el total (atómico)
create or replace function public.folia_ia_usar(p_owner uuid, p_dia date) returns integer
language sql security definer set search_path = public as $$
  insert into public.folia_ia_uso (owner, dia, n) values (p_owner, p_dia, 1)
  on conflict (owner, dia) do update set n = public.folia_ia_uso.n + 1
  returning n;
$$;
revoke execute on function public.folia_ia_usar(uuid, date) from public, anon, authenticated;
