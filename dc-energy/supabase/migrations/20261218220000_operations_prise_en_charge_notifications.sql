-- Les notifications Opérations ne doivent plus rester sur « Commandes à prendre en charge »
-- une fois la commande prise en charge, ni compter les citernes déjà en livraison.
-- À appliquer manuellement dans l'éditeur SQL Supabase.

begin;

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.dce_workflow_notification_route(text,jsonb)'::regprocedure);

  v_new := replace(
    v_def,
    $old$
    elsif v_status = 'attente_operations' or v_status = 'en_cours' then
      select count(*), coalesce(string_agg(coalesce(c->>'ref', ordinality::text), ',' order by ordinality), '')
        into v_load_count, v_load_fingerprint
      from jsonb_array_elements(coalesce(p_row->'citernes', '[]'::jsonb))
        with ordinality as x(c, ordinality)
      where nullif(c->>'quantite', '') is not null
        and coalesce(c->>'statut', 'en_attente') not in ('chargee', 'livree');
      v_load_count := coalesce(v_load_count, 0);
      v_load_fingerprint := md5(coalesce(v_load_fingerprint, ''));
      v_stage := 'operations:' || v_status || ':' || v_load_fingerprint;
      v_roles := array['operations', 'directeur_operations', 'transitaire'];
      v_body := case when v_load_count > 0
        then format('Commande à traiter par les Opérations — %s citerne(s) à charger.', v_load_count)
        else 'Commande transmise aux Opérations pour prise en charge.'
      end;
      v_view := 'attente';
$old$,
    $new$
    elsif v_status = 'attente_operations' then
      v_stage := 'operations:attente_operations';
      v_roles := array['operations', 'directeur_operations', 'transitaire'];
      v_body := 'Commande transmise aux Opérations pour prise en charge.';
      v_view := 'attente';
    elsif v_status = 'en_cours' then
      select count(*), coalesce(string_agg(coalesce(c->>'ref', ordinality::text), ',' order by ordinality), '')
        into v_load_count, v_load_fingerprint
      from jsonb_array_elements(coalesce(p_row->'citernes', '[]'::jsonb))
        with ordinality as x(c, ordinality)
      where nullif(c->>'quantite', '') is not null
        and coalesce(c->>'statut', 'en_attente') not in ('chargee', 'en_livraison', 'livree');
      v_load_count := coalesce(v_load_count, 0);
      v_load_fingerprint := md5(coalesce(v_load_fingerprint, ''));
      v_roles := array['operations', 'directeur_operations', 'transitaire'];
      if v_load_count > 0 then
        v_stage := 'operations:en_cours:' || v_load_fingerprint;
        v_body := format('Commande à traiter par les Opérations — %s citerne(s) à charger.', v_load_count);
        v_view := 'bons_a_charger';
      elsif exists (
        select 1
        from jsonb_array_elements(coalesce(p_row->'citernes', '[]'::jsonb)) as c(value)
        where nullif(c.value->>'quantite', '') is not null
          and coalesce(c.value->>'statut', 'en_attente') = 'en_livraison'
      ) then
        v_stage := 'operations:en_livraison';
        v_body := 'Citernes en cours de livraison.';
        v_view := 'suivi_bl';
      else
        return null;
      end if;
$new$
  );

  if v_new = v_def then
    raise exception 'Branche Opérations introuvable dans dce_workflow_notification_route().';
  end if;

  execute v_new;
end $$;

-- Notifications encore actives alors que la commande n'attend plus de prise en charge
-- et qu'aucune citerne n'est encore à charger.
update public.notifications n
set status = 'traitee',
    processed_at = now()
where n.scope = 'dcenergy'
  and n.type = 'workflow'
  and n.status = 'active'
  and n.source_table = 'commandes_clients'
  and n.view = 'attente'
  and exists (
    select 1
    from public.commandes_clients c
    where c.id = n.source_id
      and c.statut is distinct from 'attente_operations'
      and not exists (
        select 1
        from jsonb_array_elements(coalesce(c.citernes, '[]'::jsonb)) as ct(value)
        where nullif(ct.value->>'quantite', '') is not null
          and coalesce(ct.value->>'statut', 'en_attente') not in ('chargee', 'en_livraison', 'livree')
      )
      and not exists (
        select 1
        from jsonb_array_elements(coalesce(c.citernes, '[]'::jsonb)) as ct(value)
        where nullif(ct.value->>'quantite', '') is not null
          and coalesce(ct.value->>'statut', 'en_attente') = 'en_livraison'
      )
  );

-- Citernes encore à charger : la notification doit ouvrir « Bons à charger ».
update public.notifications n
set view = 'bons_a_charger',
    body = 'Commande à traiter par les Opérations — citernes à charger.'
where n.scope = 'dcenergy'
  and n.type = 'workflow'
  and n.status = 'active'
  and n.source_table = 'commandes_clients'
  and n.view = 'attente'
  and exists (
    select 1
    from public.commandes_clients c
    where c.id = n.source_id
      and c.statut = 'en_cours'
      and exists (
        select 1
        from jsonb_array_elements(coalesce(c.citernes, '[]'::jsonb)) as ct(value)
        where nullif(ct.value->>'quantite', '') is not null
          and coalesce(ct.value->>'statut', 'en_attente') not in ('chargee', 'en_livraison', 'livree')
      )
  );

-- Citernes déjà parties : la notification doit ouvrir le suivi BL.
update public.notifications n
set view = 'suivi_bl',
    body = 'Citernes en cours de livraison.'
where n.scope = 'dcenergy'
  and n.type = 'workflow'
  and n.status = 'active'
  and n.source_table = 'commandes_clients'
  and n.view = 'attente'
  and exists (
    select 1
    from public.commandes_clients c
    where c.id = n.source_id
      and c.statut = 'en_cours'
      and exists (
        select 1
        from jsonb_array_elements(coalesce(c.citernes, '[]'::jsonb)) as ct(value)
        where nullif(ct.value->>'quantite', '') is not null
          and coalesce(ct.value->>'statut', 'en_attente') = 'en_livraison'
      )
  );

-- Ordres DG de stock enregistrés par défaut sur la vue « attente ».
update public.notifications
set view = 'gestion_stock'
where scope = 'dcenergy'
  and type = 'ordre_dg'
  and status = 'active'
  and view = 'attente'
  and (
    title ilike '%Mouvement de stock%'
    or title ilike '%Stock carburant%'
    or title ilike '%Dossier GAPD%'
  );

update public.notifications
set view = 'intentions_commande'
where scope = 'dcenergy'
  and type = 'ordre_dg'
  and status = 'active'
  and view = 'attente'
  and title ilike '%Intention de commande%';

commit;
