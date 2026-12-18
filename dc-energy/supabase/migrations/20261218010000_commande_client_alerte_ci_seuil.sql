begin;

-- Permit only the signed accounting transition to DG/DGA without prior CI approval.
create or replace function public.enforce_customer_order_threshold_ci()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := public.current_app_role();
  v_encours numeric := 0;
  v_credit numeric := 100000000;
  v_montant numeric := coalesce(new.montant, 0);
  v_engagement numeric;
  v_engagement_text text;
  v_client_params jsonb;
  v_client_found boolean := false;
  v_depasse boolean := false;
begin
  if auth.uid() is null or v_role = 'administrateur' then
    return new;
  end if;

  if new.statut is distinct from 'attente_dg_final' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.statut is not distinct from old.statut then
      return new;
    end if;

    if v_role = 'comptabilite'
       and old.statut = 'attente_comptable_seuil'
       and coalesce(new.filiale, '') in ('', 'DC Energy')
       and new.comptable_seuil_valide_par is not null
       and new.comptable_seuil_valide_le is not null then
      return new;
    end if;
  end if;

  if new.client is not null then
    select coalesce(c.encours, 0), coalesce(c.seuil_credit, 0)
      into v_encours, v_credit
    from public.clients c
    where c.nom = new.client
      and c.filiale = new.filiale
    order by c.created_at desc
    limit 1;

    v_client_found := found;
  end if;

  if not v_client_found then
    v_encours := 0;
    v_credit := 100000000;
  end if;

  begin
    select pg.valeur::jsonb
      into v_client_params
    from public.parametres_groupe pg
    where pg.cle = 'dce_clients_parametres'
    limit 1;
  exception
    when invalid_text_representation then
      raise exception 'Les paramètres de seuils clients sont invalides; la commande ne peut pas être transmise au DG.';
  end;

  if new.client is not null
     and jsonb_typeof(v_client_params -> new.client) = 'object' then
    v_engagement_text := v_client_params #>> array[new.client, 'seuilEngagement'];
  end if;

  if nullif(btrim(v_engagement_text), '') is not null then
    begin
      v_engagement := btrim(v_engagement_text)::numeric;
    exception
      when invalid_text_representation or numeric_value_out_of_range then
        raise exception 'Le seuil d''engagement personnalisé du client "%" est invalide.', new.client;
    end;
  end if;

  v_depasse :=
    (v_encours + v_montant > v_credit)
    or (coalesce(v_engagement, 0) > 0 and v_montant > v_engagement);

  if v_depasse then
    if tg_op = 'INSERT' then
      raise exception 'La commande dépasse un seuil client; une validation préalable du Contrôle Interne est requise.';
    elsif old.statut is distinct from 'attente_operations'
       or old.controle_seuil_valide_par is null
       or old.controle_seuil_valide_le is null then
      raise exception 'La commande dépasse un seuil client; transmettez-la au statut attente_controle_seuil et faites-la valider par le Contrôle Interne avant le DG.';
    end if;
  end if;

  return new;
end;
$$;

-- Private notification helper; callable by the secure trigger, not application roles.
create or replace function public.creer_notifications_role(
  p_roles text[],
  p_type text,
  p_title text,
  p_body text,
  p_view text,
  p_source_table text,
  p_source_id uuid,
  p_dedupe_key text
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_inserted integer;
begin
  if p_roles is null
     or cardinality(p_roles) = 0
     or p_source_id is null
     or p_dedupe_key is null then
    return 0;
  end if;

  insert into public.notifications (
    profile_id, scope, type, title, body, view, source_table, source_id, dedupe_key, status
  )
  select
    p.id,
    'dcenergy',
    p_type,
    p_title,
    p_body,
    coalesce(nullif(p_view, ''), 'attente'),
    p_source_table,
    p_source_id,
    p_dedupe_key,
    'active'
  from public.profiles p
  where p.actif is true
    and p.scope = 'dcenergy'
    and p.role = any(p_roles)
  on conflict (profile_id, dedupe_key) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;

create or replace function public.notifier_ci_commande_seuil_validee()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role text;
  v_credit numeric := 0;
  v_encours numeric := 0;
  v_engagement numeric := 0;
  v_depasse_credit boolean := false;
  v_depasse_engagement boolean := false;
  v_config jsonb := '{}'::jsonb;
  v_engagement_text text;
  v_details text := '';
  v_client_found boolean := false;
begin
  -- Uniquement une validation comptable DCE vers DG/DGA.
  if auth.uid() is null
     or old.statut is distinct from 'attente_comptable_seuil'
     or new.statut is distinct from 'attente_dg_final'
     or coalesce(new.filiale, '') not in ('', 'DC Energy') then
    return new;
  end if;

  v_role := public.current_app_role();

  if v_role is distinct from 'comptabilite' then
    return new;
  end if;

  -- La signature comptable doit être présente.
  if new.comptable_seuil_valide_par is null
     or new.comptable_seuil_valide_le is null then
    return new;
  end if;

  -- Seuil de crédit : exclusivement celui enregistré sur le client.
  select
    coalesce(c.seuil_credit, 0),
    coalesce(c.encours, 0)
  into v_credit, v_encours
  from public.clients c
  where c.nom = new.client
    and coalesce(c.filiale, '') in ('', 'DC Energy')
  limit 1;

  v_client_found := found;

  if v_client_found then
    v_depasse_credit :=
      v_credit > 0
      and v_encours + coalesce(new.montant, 0) > v_credit;
  end if;

  -- Seuil d'engagement : exclusivement la configuration du client.
  select coalesce(pg.valeur::jsonb, '{}'::jsonb)
  into v_config
  from public.parametres_groupe pg
  where pg.cle = 'dce_clients_parametres'
  limit 1;

  v_engagement_text :=
    v_config #>> array[new.client, 'seuilEngagement'];

  if coalesce(v_engagement_text, '') ~ '^[0-9]+([.][0-9]+)?$' then
    v_engagement := v_engagement_text::numeric;
  end if;

  v_depasse_engagement :=
    v_engagement > 0
    and coalesce(new.montant, 0) > v_engagement;

  -- Aucun dépassement : aucune notification CI.
  if not v_depasse_credit and not v_depasse_engagement then
    return new;
  end if;

  if v_depasse_credit then
    v_details := v_details
      || format(
        'Crédit dépassé : encours %s + commande %s > seuil %s. ',
        v_encours,
        coalesce(new.montant, 0),
        v_credit
      );
  end if;

  if v_depasse_engagement then
    v_details := v_details
      || format(
        'Engagement dépassé : commande %s > seuil %s. ',
        coalesce(new.montant, 0),
        v_engagement
      );
  end if;

  -- Alerte informative : jamais une tâche de validation.
  perform public.creer_notifications_role(
    array['controle'],
    'alerte',
    'Commande validée malgré un dépassement de seuil',
    format(
      'La Comptabilité a validé la commande %s du client %s. %sTransmission directe au DG/DGA. Aucune action de visa CI requise.',
      coalesce(new.ref, new.id::text),
      coalesce(new.client, 'Client non renseigné'),
      v_details
    ),
    null,
    'commandes_clients',
    new.id,
    'ci-seuil-valide:' || new.id::text
  );

  return new;
end;
$function$;

drop trigger if exists trg_notifier_ci_commande_seuil_validee
on public.commandes_clients;

create trigger trg_notifier_ci_commande_seuil_validee
after update of statut
on public.commandes_clients
for each row
when (
  old.statut is distinct from new.statut
  and old.statut = 'attente_comptable_seuil'
  and new.statut = 'attente_dg_final'
)
execute function public.notifier_ci_commande_seuil_validee();

revoke all on function public.creer_notifications_role(text[], text, text, text, text, text, uuid, text)
from public, anon, authenticated;

revoke all on function public.notifier_ci_commande_seuil_validee()
from public, anon, authenticated;

commit;
