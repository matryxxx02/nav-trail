-- Droits d'accès aux tables pour l'API (Data API).
--
-- Les projets Supabase récents ne donnent plus automatiquement aux rôles `anon`
-- et `authenticated` l'accès aux nouvelles tables de `public` : il faut l'accorder
-- explicitement. Les règles RLS de la migration précédente filtrent ensuite les lignes.

-- Profils : lisibles par tous, modifiables par leur propriétaire (RLS)
grant select on public.profiles to anon, authenticated;
grant insert, update, delete on public.profiles to authenticated;

-- Itinéraires et activités : uniquement pour un utilisateur connecté (anonyme compris),
-- et seulement ses propres lignes (RLS)
grant select, insert, update, delete on public.routes to authenticated;
grant select, insert, update, delete on public.activities to authenticated;
