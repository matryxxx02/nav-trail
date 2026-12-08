-- Trail Nav : profils, itinéraires et activités.
--
-- Première étape avant les comptes : chaque appareil ouvre une session anonyme
-- (auth.signInAnonymously). Le profil et les données appartiennent à cet
-- utilisateur anonyme. Relier plus tard la session à un e-mail ou à Apple
-- garde le même identifiant : rien à migrer.
--
-- Les données restent d'abord sur l'appareil (IndexedDB) ; Supabase en garde une copie.

-- Profils : un par utilisateur, visibles par tous (nom, sport, totaux)
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  sport text not null default 'run' check (sport in ('run', 'hike', 'ride')),
  color text not null default '#1c5e3d' check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- totaux recalculés par l'app à chaque synchronisation
  activity_count integer not null default 0,
  total_distance double precision not null default 0,
  total_gain double precision not null default 0,
  total_time double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Itinéraires et activités : privés, la trace complète est dans `data`
create table public.routes (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  name text not null,
  distance double precision not null,
  gain double precision not null,
  data jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  primary key (owner_id, id)
);

create table public.activities (
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  name text not null,
  type text not null check (type in ('run', 'hike', 'ride')),
  started_at timestamptz not null,
  distance double precision not null,
  gain double precision not null,
  moving_time double precision not null,
  data jsonb not null,
  updated_at timestamptz not null,
  primary key (owner_id, id)
);

alter table public.profiles enable row level security;
alter table public.routes enable row level security;
alter table public.activities enable row level security;

-- Profils : lecture pour tous, écriture par le propriétaire seulement
create policy "profils visibles par tous" on public.profiles
  for select to anon, authenticated using (true);
create policy "créer son profil" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "modifier son profil" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "supprimer son profil" on public.profiles
  for delete to authenticated using (id = (select auth.uid()));

-- Itinéraires et activités : accès par le propriétaire seulement
create policy "mes itinéraires" on public.routes
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "mes activités" on public.activities
  for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
