-- Dépassement de seuil : justification Comptabilité, puis validation DG/DGA.
-- Le Contrôle Interne ne valide plus cette étape.

begin;

alter table public.commandes_clients
  add column if not exists justification_seuil text;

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
  v_justification text := btrim(coalesce(new.justification_seuil, ''));
begin
  if auth.uid() is null or v_role = 'administrateur' then
    return new;
  end if;

  if new.statut = 'attente_controle_seuil'
     and (tg_op = 'INSERT' or old.statut is distinct from 'attente_controle_seuil') then
    raise exception 'Les dépassements de seuil sont justifiés par la Comptabilité, puis validés par le DG/DGA.';
  end if;

  if tg_op = 'UPDATE'
     and old.statut = 'attente_controle_seuil'
     and new.statut in ('attente_operations', 'en_cours') then
    raise exception 'Le Contrôle Interne ne valide plus les dépassements de seuil. La Comptabilité justifie, puis le DG/DGA valide.';
  end if;

  if new.statut is distinct from 'attente_dg_final' then
    return new;
  end if;

  if tg_op = 'UPDATE' and new.statut is not distinct from old.statut then
    return new;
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

  if not v_depasse then
    return new;
  end if;

  if char_length(v_justification) < 10 then
    raise exception 'Un dépassement de seuil exige une justification d''au moins 10 caractères avant la validation DG/DGA.';
  end if;

  if tg_op = 'UPDATE'
     and v_role in ('comptabilite', 'dg', 'dga')
     and old.statut in ('attente_comptable_seuil', 'attente_controle_seuil')
     and new.comptable_seuil_valide_par is not null
     and new.comptable_seuil_valide_le is not null then
    return new;
  end if;

  raise exception 'Un dépassement de seuil doit être justifié par la Comptabilité avant la validation DG/DGA.';
end;
$$;

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef(
    'public.can_process_assigned_stage(text,text,text,uuid)'::regprocedure
  );

  v_new := replace(
    v_def,
    '(v_role = ''comptabilite'' and p_status = ''attente_comptable_seuil'')',
    '(v_role = ''comptabilite'' and p_status in (''attente_comptable_seuil'', ''attente_controle_seuil''))'
  );

  if v_new = v_def then
    raise exception 'Droit Comptabilité introuvable dans can_process_assigned_stage().';
  end if;

  v_def := v_new;
  v_new := replace(
    v_def,
    '''attente_controle_seuil'', ''attente_controle_interne_vente''',
    '''attente_controle_interne_vente'''
  );

  if v_new = v_def then
    raise exception 'Étape seuil CI introuvable dans can_process_assigned_stage().';
  end if;

  execute v_new;
end $$;

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.dce_workflow_notification_route(text,jsonb)'::regprocedure);

  v_new := replace(v_def, 'v_stage := ''controle_seuil'';', 'v_stage := ''comptabilite_seuil_justification'';');
  if v_new = v_def then
    raise exception 'Route de notification seuil introuvable.';
  end if;
  v_def := v_new;
  v_new := replace(
    v_def,
    'v_body := ''Dépassement du seuil de créance à valider.'';',
    'v_roles := array[''comptable'', ''comptabilite'', ''daf''];
      v_body := ''Dépassement du seuil de créance à justifier avant validation DG/DGA.'';'
  );
  if v_new = v_def then
    raise exception 'Texte de notification seuil introuvable.';
  end if;
  v_def := v_new;
  v_new := replace(v_def, 'v_view := ''seuils_a_valider'';', 'v_view := ''commandes_clients_seuil'';');
  if v_new = v_def then
    raise exception 'Vue de notification seuil introuvable.';
  end if;
  -- The previous branch still assigns CI roles; overwrite that assignment in the seuil branch only.
  v_def := v_new;
  v_new := replace(
    v_def,
    'v_stage := ''comptabilite_seuil_justification'';
      v_roles := array[''controle''];',
    'v_stage := ''comptabilite_seuil_justification'';
      v_roles := array[''comptable'', ''comptabilite'', ''daf''];'
  );
  if v_new = v_def then
    raise exception 'Rôles de notification seuil introuvables.';
  end if;

  execute v_new;
end $$;

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.enqueue_activity_push()'::regprocedure);

  v_new := replace(
    v_def,
    '''attente_controle_interne_vente'', ''attente_controle_seuil''',
    '''attente_controle_interne_vente'''
  );

  if v_new <> v_def then
    v_def := v_new;
  end if;

  v_new := replace(
    v_def,
    'elsif new.statut = ''attente_comptable_seuil'' then roles := array[''comptable''];',
    'elsif new.statut in (''attente_comptable_seuil'', ''attente_controle_seuil'') then roles := array[''comptable''];'
  );

  if v_new = v_def and position('attente_controle_seuil' in v_def) > 0 then
    raise exception 'Notification push seuil introuvable dans enqueue_activity_push().';
  end if;

  if v_new <> v_def then
    execute v_new;
  end if;
end $$;

commit;
