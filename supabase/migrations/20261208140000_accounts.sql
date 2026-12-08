-- Trail Nav : comptes e-mail + mot de passe.
--
-- Les profils sont désormais liés à un vrai compte (auth.signUp) : on retrouve son
-- profil et ses données sur n'importe quel appareil en se connectant.

-- Activités récentes d'un profil, visibles par tous : le résumé seulement
-- (nom, sport, date, distance, dénivelé, durée), jamais la trace GPS.
-- La table reste privée ; cette fonction est la seule lecture publique.
create function public.profile_activities(profile_id uuid, max_count integer default 20)
returns table (
  id text,
  name text,
  type text,
  started_at timestamptz,
  distance double precision,
  gain double precision,
  moving_time double precision
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.name, a.type, a.started_at, a.distance, a.gain, a.moving_time
  from public.activities a
  where a.owner_id = profile_id
    and exists (select 1 from public.profiles p where p.id = profile_id)
  order by a.started_at desc
  limit least(greatest(max_count, 1), 50);
$$;

revoke execute on function public.profile_activities(uuid, integer) from public;
grant execute on function public.profile_activities(uuid, integer) to anon, authenticated;

-- Suppression de son compte : profil, itinéraires et activités partent avec
-- (on delete cascade).
create function public.delete_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
