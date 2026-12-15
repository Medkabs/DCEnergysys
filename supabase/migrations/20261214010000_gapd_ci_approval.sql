alter table public.gapd_dossiers
  add column if not exists controle_statut text not null default 'attente',
  add column if not exists controle_valide_par text,
  add column if not exists controle_valide_le text;

update public.gapd_dossiers
set controle_statut = 'attente'
where controle_statut is null
   or controle_statut not in ('attente', 'valide', 'rejete');

alter table public.gapd_dossiers
  alter column controle_statut set default 'attente',
  alter column controle_statut set not null;

alter table public.gapd_dossiers
  drop constraint if exists gapd_dossiers_controle_statut_check;
alter table public.gapd_dossiers
  add constraint gapd_dossiers_controle_statut_check
  check (controle_statut in ('attente', 'valide', 'rejete'));

create or replace function public.garde_controle_gapd()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_nom text;
  v_today text := to_char((now() at time zone 'Africa/Conakry')::date, 'YYYY-MM-DD');
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.controle_statut := 'attente';
      new.controle_valide_par := null;
      new.controle_valide_le := null;
    end if;
    return new;
  end if;

  if new.controle_statut is not distinct from old.controle_statut
     and new.controle_valide_par is not distinct from old.controle_valide_par
     and new.controle_valide_le is not distinct from old.controle_valide_le then
    return new;
  end if;

  if new.controle_statut in ('valide', 'rejete') then
    if auth.uid() is null or v_role not in ('controle', 'dg', 'dga') then
      raise exception 'Seul le Contrôle Interne peut décider sur une GAPD.'
        using errcode = '42501';
    end if;
    if old.lettre_statut is distinct from 'signee'
       or old.controle_statut is distinct from 'attente' then
      raise exception 'Cette GAPD n''est pas en attente de validation du Contrôle Interne.';
    end if;
    if (to_jsonb(new) - array['controle_statut', 'controle_valide_par', 'controle_valide_le'])
       is distinct from
       (to_jsonb(old) - array['controle_statut', 'controle_valide_par', 'controle_valide_le']) then
      raise exception 'Une décision GAPD ne peut modifier que les champs de validation du Contrôle Interne.'
        using errcode = '42501';
    end if;

    v_nom := coalesce(public.app_nom_courant(), auth.jwt()->>'email');
    if nullif(trim(v_nom), '') is null then
      raise exception 'Le profil du validateur est introuvable.'
        using errcode = '42501';
    end if;
    new.controle_valide_par := case
      when v_role in ('dg', 'dga') then v_nom || ' (' ||
        case when v_role = 'dga' then 'DGA' else 'DG' end ||
        ' agissant pour Contrôle Interne)'
      else v_nom
    end;
    new.controle_valide_le := v_today;
    return new;
  end if;

  if new.controle_statut = 'attente'
     and new.controle_valide_par is null
     and new.controle_valide_le is null
     and old.controle_statut in ('valide', 'rejete')
     and new.lettre_statut = 'non_redigee'
     and new.date_envoi_dg is null
     and new.dg_signe_par is null
     and new.dg_signe_le is null
     and new.dg_code is null
     and v_role in ('comptable', 'comptabilite', 'administrateur') then
    if (to_jsonb(new) - array[
         'controle_statut', 'controle_valide_par', 'controle_valide_le',
         'lettre_statut', 'date_envoi_dg', 'dg_signe_par', 'dg_signe_le', 'dg_code'
       ]) is distinct from
       (to_jsonb(old) - array[
         'controle_statut', 'controle_valide_par', 'controle_valide_le',
         'lettre_statut', 'date_envoi_dg', 'dg_signe_par', 'dg_signe_le', 'dg_code'
       ]) then
      raise exception 'La réinitialisation GAPD ne peut modifier que les champs du circuit de signature.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.controle_statut = 'attente'
     and new.controle_valide_par is null
     and new.controle_valide_le is null
     and old.controle_statut in ('valide', 'rejete')
     and old.lettre_statut = 'attente_signature_dg'
     and new.lettre_statut = 'signee'
     and v_role in ('dg', 'dga') then
    if (to_jsonb(new) - array[
         'controle_statut', 'controle_valide_par', 'controle_valide_le',
         'lettre_statut', 'dg_signe_par', 'dg_signe_le', 'dg_code'
       ]) is distinct from
       (to_jsonb(old) - array[
         'controle_statut', 'controle_valide_par', 'controle_valide_le',
         'lettre_statut', 'dg_signe_par', 'dg_signe_le', 'dg_code'
       ]) then
      raise exception 'La signature DG ne peut modifier que les champs de signature et de validation GAPD.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'Transition de validation GAPD non autorisée.'
    using errcode = '42501';
end;
$$;

revoke all on function public.garde_controle_gapd() from public, anon, authenticated;

drop trigger if exists trg_garde_controle_gapd on public.gapd_dossiers;
create trigger trg_garde_controle_gapd
before insert or update on public.gapd_dossiers
for each row execute function public.garde_controle_gapd();

create or replace function public.traiter_gapd_controle(
  p_ref text,
  p_decision text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_dossier public.gapd_dossiers%rowtype;
begin
  if auth.uid() is null or v_role not in ('controle', 'dg', 'dga') then
    raise exception 'Accès refusé : décision réservée au Contrôle Interne.'
      using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('valide', 'rejete') then
    raise exception 'Décision GAPD invalide.';
  end if;

  select * into v_dossier
  from public.gapd_dossiers
  where ref = p_ref
  for update;

  if not found then
    raise exception 'Dossier GAPD introuvable.';
  end if;
  if v_dossier.lettre_statut is distinct from 'signee'
     or v_dossier.controle_statut is distinct from 'attente' then
    raise exception 'Cette GAPD n''est pas en attente de validation du Contrôle Interne.';
  end if;

  update public.gapd_dossiers
  set controle_statut = p_decision
  where id = v_dossier.id
  returning * into v_dossier;

  return jsonb_build_object(
    'success', true,
    'ref', v_dossier.ref,
    'controle_statut', v_dossier.controle_statut,
    'valide_par', v_dossier.controle_valide_par,
    'valide_le', v_dossier.controle_valide_le
  );
end;
$$;

revoke all on function public.traiter_gapd_controle(text, text) from public, anon;
grant execute on function public.traiter_gapd_controle(text, text) to authenticated;
