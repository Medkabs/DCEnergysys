begin;

alter table public.factures_transport
  add column if not exists mode_tarif text,
  add column if not exists montant_forfait numeric,
  add column if not exists depot_origine text;

drop function if exists public.dce_generer_facture_transport_bl(uuid, text);
drop function if exists public.creer_autorisation_paiement_transport_atomique(jsonb);

create or replace function public.creer_facture_transport_consolidee(
  p_facture jsonb,
  p_autorisation jsonb,
  p_bls jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_profile public.profiles%rowtype;
  v_item jsonb;
  v_commande_id uuid;
  v_commande public.commandes_clients%rowtype;
  v_citernes jsonb;
  v_bl jsonb;
  v_bl_index integer;
  v_bl_count integer;
  v_bl_ref text;
  v_bl_refs text[] := '{}';
  v_expected_bl_refs text;
  v_transporteur_key text;
  v_transporteur_label text;
  v_actual_qty numeric;
  v_requested_qty numeric;
  v_total_qty numeric := 0;
  v_mode text;
  v_montant_forfait numeric;
  v_forfait numeric;
  v_price numeric;
  v_price_count integer;
  v_amount numeric;
  v_destination text;
  v_depot_origine text;
  v_qty_text text;
  v_facture public.factures_transport%rowtype;
  v_autorisation public.autorisations_paiement%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Session requise.' using errcode = '42501';
  end if;

  select p.* into v_profile
  from public.profiles p
  where p.id = auth.uid()
    and p.actif is true;

  if not found
     or coalesce(v_profile.scope, '') <> 'dcenergy'
     or v_profile.role not in (
       'administrateur',
       'dg',
       'dga',
       'comptable',
       'comptabilite',
       'daf'
     ) then
    raise exception 'Seule la Comptabilité ou la Direction peut créer une facture transport.'
      using errcode = '42501';
  end if;

  if jsonb_typeof(p_facture) is distinct from 'object'
     or jsonb_typeof(p_autorisation) is distinct from 'object'
     or jsonb_typeof(p_bls) is distinct from 'array'
     or jsonb_array_length(p_bls) = 0 then
    raise exception 'Données de facturation transport invalides.'
      using errcode = '22023';
  end if;

  v_mode := lower(btrim(coalesce(p_facture->>'mode_tarif', '')));
  if v_mode not in ('litre', 'forfait_bl', 'forfait_global') then
    raise exception 'Mode tarifaire invalide.'
      using errcode = '22023';
  end if;

  if nullif(btrim(p_facture->>'ref'), '') is null
     or nullif(btrim(p_autorisation->>'ref'), '') is null
     or p_autorisation->>'dossier_ref' is distinct from p_facture->>'ref'
     or p_facture->>'filiale' is distinct from 'DC Energy'
     or p_autorisation->>'filiale' is distinct from 'DC Energy'
     or p_autorisation->>'categorie' is distinct from 'transport'
     or p_autorisation->>'statut' is distinct from 'attente_controle_interne'
     or p_facture->>'categorie' is null then
    raise exception 'Références, filiale, catégorie ou statut invalides.'
      using errcode = '22023';
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_bls)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or nullif(btrim(v_item->>'commande_id'), '') is null
       or nullif(btrim(v_item->>'bl_interne_ref'), '') is null
       or nullif(btrim(v_item->>'bl_ref'), '') is null
       or nullif(btrim(v_item->>'quantite'), '') is null then
      raise exception 'Une commande ou une référence de BL est manquante.'
        using errcode = '22023';
    end if;

    perform (v_item->>'commande_id')::uuid;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_bls) bl(value)
    group by (value->>'commande_id')::uuid,
             btrim(value->>'bl_interne_ref')
    having count(*) > 1
  ) then
    raise exception 'La sélection contient plusieurs fois le même BL.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_bls) bl(value)
    group by btrim(value->>'bl_ref')
    having count(*) > 1
  ) then
    raise exception 'La sélection contient plusieurs fois le même numéro de BL.'
      using errcode = '22023';
  end if;

  for v_commande_id in
    select distinct (value->>'commande_id')::uuid
    from jsonb_array_elements(p_bls) bl(value)
  loop
    select c.*
      into v_commande
    from public.commandes_clients c
    where c.id = v_commande_id
    for update;

    if not found then
      raise exception 'Commande introuvable.' using errcode = 'P0002';
    end if;

    v_citernes := coalesce(v_commande.citernes, '[]'::jsonb);
    if jsonb_typeof(v_citernes) is distinct from 'array' then
      raise exception 'Liste de BL invalide.' using errcode = '22023';
    end if;

    for v_item in
      select value
      from jsonb_array_elements(p_bls) bl(value)
      where (value->>'commande_id')::uuid = v_commande_id
    loop
      v_bl_index := null;
      v_bl := null;
      v_bl_count := 0;

      for v_bl in
        select value
        from jsonb_array_elements(v_citernes) bl(value)
      loop
        if v_bl->>'ref' = btrim(v_item->>'bl_interne_ref') then
          v_bl_count := v_bl_count + 1;
        end if;
      end loop;

      if v_bl_count <> 1 then
        raise exception 'BL % introuvable ou dupliqué.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '22023';
      end if;

      select value, ordinality::integer
        into v_bl, v_bl_index
      from jsonb_array_elements(v_citernes)
        with ordinality as bl(value, ordinality)
      where value->>'ref' = btrim(v_item->>'bl_interne_ref');

      if coalesce(v_bl->>'statut', '') is distinct from 'livree'
         and coalesce(v_bl->>'livre', '') is distinct from 'true' then
        raise exception 'Le BL % doit être livré avant facturation.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '22023';
      end if;

      if nullif(btrim(v_bl->>'factureTransportRef'), '') is not null then
        raise exception 'Le BL % possède déjà une facture transport.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '23505';
      end if;

      v_bl_ref := coalesce(
        nullif(btrim(v_bl->>'numeroBLReel'), ''),
        btrim(v_item->>'bl_interne_ref')
      );

      if btrim(v_item->>'bl_ref') is distinct from v_bl_ref then
        raise exception 'Le numéro du BL % ne correspond pas à la commande.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '22023';
      end if;

      v_bl_refs := array_append(v_bl_refs, v_bl_ref);

      v_qty_text := replace(
        regexp_replace(
          btrim(coalesce(nullif(v_bl->>'quantiteLivree', ''), v_bl->>'quantite', '')),
          '[[:space:]]',
          '',
          'g'
        ),
        ',',
        '.'
      );

      if v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
        raise exception 'Quantité livrée invalide pour le BL %.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '22023';
      end if;

      v_actual_qty := v_qty_text::numeric;

      v_qty_text := replace(
        regexp_replace(btrim(v_item->>'quantite'), '[[:space:]]', '', 'g'),
        ',',
        '.'
      );

      if v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
        raise exception 'Quantité livrée invalide pour le BL %.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '22023';
      end if;

      v_requested_qty := v_qty_text::numeric;

      if v_actual_qty <= 0
         or v_actual_qty is distinct from v_requested_qty then
        raise exception 'La quantité livrée du BL % a changé.',
          btrim(v_item->>'bl_interne_ref')
          using errcode = '22023';
      end if;

      v_total_qty := v_total_qty + v_actual_qty;

      declare
        v_bl_transporteur text;
        v_transport_mode text;
        v_supplier_count integer;
        v_supplier_actif boolean;
        v_quitus_date_expiration date;
      begin
        v_transport_mode := lower(btrim(coalesce(v_commande.transporteur, '')));

        if v_transport_mode = 'interne' then
          v_bl_transporteur := 'interne';
        elsif v_transport_mode = 'client' then
          v_bl_transporteur := 'client';
        elsif v_transport_mode = 'enregistre' then
          v_bl_transporteur := coalesce(
            nullif(btrim(v_bl->>'transporteurNom'), ''),
            nullif(btrim(v_commande.transporteur_nom), '')
          );

          if v_bl_transporteur is null then
            raise exception 'Transporteur externe manquant pour le BL %.',
              btrim(v_item->>'bl_interne_ref')
              using errcode = '22023';
          end if;

          v_bl_transporteur := lower(regexp_replace(
            btrim(v_bl_transporteur), '[[:space:]]+', ' ', 'g'
          ));

          select
            count(*)::integer,
            coalesce(bool_and(lower(btrim(coalesce(ft.statut, ''))) = 'actif'), false),
            min(ft.quitus_date_expiration)
          into
            v_supplier_count,
            v_supplier_actif,
            v_quitus_date_expiration
          from public.fournisseurs_transport ft
          where lower(regexp_replace(
            btrim(concat(ft.nom, case when ft.prenom is not null then ' ' || ft.prenom else '' end)),
            '[[:space:]]+', ' ', 'g'
          )) = v_bl_transporteur
             or lower(regexp_replace(
            btrim(concat(ft.prenom, case when ft.nom is not null then ' ' || ft.nom else '' end)),
            '[[:space:]]+', ' ', 'g'
          )) = v_bl_transporteur;

          if v_supplier_count <> 1 then
            raise exception 'Le transporteur externe % doit correspondre à un seul fournisseur enregistré.',
              v_bl_transporteur
              using errcode = '22023';
          end if;

          if not v_supplier_actif
             or v_quitus_date_expiration is null
             or v_quitus_date_expiration < current_date then
            raise exception 'Le transporteur % est inactif ou son quitus fiscal est absent ou expiré.',
              v_bl_transporteur
              using errcode = '22023';
          end if;
        else
          raise exception 'Mode de transport invalide pour la commande % : utilisez interne, client ou enregistre.',
            v_commande_id
            using errcode = '22023';
        end if;

        if v_transporteur_key is null then
          v_transporteur_key := v_bl_transporteur;
          v_transporteur_label := v_bl_transporteur;
        elsif v_transporteur_key is distinct from v_bl_transporteur then
          raise exception 'Les BL sélectionnés doivent appartenir au même transporteur ou mode de transport.'
            using errcode = '22023';
        end if;
      end;

      v_bl := v_bl || jsonb_build_object('factureTransportRef', p_facture->>'ref');
      v_citernes := jsonb_set(
        v_citernes,
        array[(v_bl_index - 1)::text],
        v_bl,
        false
      );
    end loop;

    update public.commandes_clients
    set citernes = v_citernes
    where id = v_commande_id;
  end loop;

  select array_agg(x.bl_ref order by x.bl_ref collate "C")
    into v_bl_refs
  from (
    select distinct unnest(v_bl_refs) as bl_ref
  ) x;

  select string_agg(bl_ref, ' + ' order by bl_ref collate "C")
    into v_expected_bl_refs
  from unnest(v_bl_refs) refs(bl_ref);

  if p_facture->>'bl_ref' is distinct from v_expected_bl_refs then
    raise exception 'La liste des BL ne correspond pas à la sélection.'
      using errcode = '22023';
  end if;

  if lower(regexp_replace(btrim(coalesce(p_facture->>'transporteur', '')), '[[:space:]]+', ' ', 'g')) is distinct from v_transporteur_key then
    raise exception 'Le transporteur de la facture ne correspond pas aux BL sélectionnés.'
      using errcode = '22023';
  end if;

  v_destination := nullif(btrim(p_facture->>'destination'), '');
  v_depot_origine := nullif(btrim(p_facture->>'depot_origine'), '');
  v_montant_forfait := null;

  if v_mode = 'litre' then
    v_qty_text := nullif(btrim(p_facture->>'prix_litre'), '');
    if v_qty_text is null or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'Prix au litre invalide.'
        using errcode = '22023';
    end if;

    v_price := v_qty_text::numeric;
    if v_price <= 0 then
      raise exception 'Prix au litre invalide.'
        using errcode = '22023';
    end if;

    if v_destination is null then
      raise exception 'Destination manquante.'
        using errcode = '22023';
    end if;

    select count(*), min(t.prix_gnf_litre)
      into v_price_count, v_forfait
    from public.tarifs_transport t
    where lower(btrim(coalesce(t.destination, ''))) = lower(v_destination)
      and (
        v_depot_origine is null
        or lower(btrim(coalesce(t.depot_origine, ''))) = lower(v_depot_origine)
      )
      and t.prix_gnf_litre is not null
      and t.prix_gnf_litre > 0;

    if v_price_count <> 1
       or v_forfait is null
       or v_price is distinct from v_forfait then
      raise exception 'Le tarif au litre ne correspond pas au tarif enregistré.'
        using errcode = '22023';
    end if;

    v_amount := round(v_price * v_total_qty);
  elsif v_mode = 'forfait_bl' or v_mode = 'forfait_global' then
    v_qty_text := nullif(btrim(p_facture->>'montant_forfait'), '');
    if v_qty_text is null or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'Montant forfaitaire invalide.'
        using errcode = '22023';
    end if;
    v_montant_forfait := v_qty_text::numeric;

    select coalesce(max(f.prix_gnf_litre), 0)
      into v_forfait
    from public.forfaits_categories f
    where lower(btrim(f.categorie)) = lower(btrim(coalesce(p_facture->>'destination', '')))
      and f.prix_gnf_litre is not null
      and f.prix_gnf_litre > 0;

    if v_forfait <= 0
       or v_montant_forfait is distinct from v_forfait then
      raise exception 'Le montant forfaitaire ne correspond pas au tarif enregistré.'
        using errcode = '22023';
    end if;

    v_amount := case
      when v_mode = 'forfait_bl'
        then round(v_montant_forfait * cardinality(v_bl_refs))
      else round(v_montant_forfait)
    end;
  end if;

  if v_amount <= 0 then
    raise exception 'Montant de facture invalide.'
      using errcode = '22023';
  end if;

  v_qty_text := replace(
    regexp_replace(btrim(coalesce(p_facture->>'quantite', '')), '[[:space:]]', '', 'g'),
    ',',
    '.'
  );
  if v_qty_text !~ '^[0-9]+([.][0-9]+)?$'
     or v_qty_text::numeric is distinct from v_total_qty then
    raise exception 'Quantité totale de facture invalide.'
      using errcode = '22023';
  end if;

  v_qty_text := nullif(btrim(p_facture->>'montant'), '');
  if v_qty_text is null
     or v_qty_text !~ '^[0-9]+([.][0-9]+)?$'
     or v_qty_text::numeric is distinct from v_amount then
    raise exception 'Montant de facture invalide.'
      using errcode = '22023';
  end if;

  v_qty_text := nullif(btrim(p_autorisation->>'montant'), '');
  if v_qty_text is null
     or v_qty_text !~ '^[0-9]+([.][0-9]+)?$'
     or v_qty_text::numeric is distinct from v_amount then
    raise exception 'Montant d''autorisation invalide.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('dce:factures_transport:ref:' || (p_facture->>'ref'))
  );
  perform pg_advisory_xact_lock(
    hashtext('dce:autorisations_paiement:ref:' || (p_autorisation->>'ref'))
  );

  if exists (
    select 1
    from public.factures_transport ft
    where ft.ref = p_facture->>'ref'
  ) then
    raise exception 'La référence de facture existe déjà.'
      using errcode = '23505';
  end if;

  if exists (
    select 1
    from public.autorisations_paiement ap
    where ap.ref = p_autorisation->>'ref'
  ) then
    raise exception 'La référence d''autorisation existe déjà.'
      using errcode = '23505';
  end if;

  insert into public.factures_transport (
    ref,
    bl_ref,
    client,
    transporteur,
    montant,
    categorie,
    destination,
    depot_origine,
    quantite,
    prix_litre,
    mode_tarif,
    montant_forfait,
    filiale
  ) values (
    p_facture->>'ref',
    v_expected_bl_refs,
    p_facture->>'client',
    p_facture->>'transporteur',
    v_amount,
    'transport',
    v_destination,
    v_depot_origine,
    v_total_qty,
    case when v_mode = 'litre' then v_price else null end,
    v_mode,
    v_montant_forfait,
    'DC Energy'
  )
  returning * into v_facture;

  insert into public.autorisations_paiement (
    ref,
    dossier_ref,
    fournisseur,
    filiale,
    categorie,
    montant,
    statut,
    jours,
    ecart,
    motif,
    pieces_jointes,
    numero_facture,
    date_emission,
    modalite_paiement,
    beneficiaire_adresse,
    emis_par
  ) values (
    p_autorisation->>'ref',
    p_autorisation->>'dossier_ref',
    p_autorisation->>'fournisseur',
    'DC Energy',
    'transport',
    v_amount,
    'attente_controle_interne',
    0,
    0,
    p_autorisation->>'motif',
    coalesce(p_autorisation->'pieces_jointes', '[]'::jsonb),
    p_autorisation->>'numero_facture',
    nullif(btrim(p_autorisation->>'date_emission'), '')::date,
    p_autorisation->>'modalite_paiement',
    p_autorisation->>'beneficiaire_adresse',
    p_autorisation->>'emis_par'
  )
  returning * into v_autorisation;

  return jsonb_build_object(
    'facture', to_jsonb(v_facture),
    'autorisation', to_jsonb(v_autorisation)
  );
end;
$function$;

create or replace function public.guard_transport_facture_insert()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_role text;
  v_scope text;
begin
  if coalesce(new.ref, '') like 'FT-%'
     or lower(coalesce(new.categorie, '')) = 'transport' then
    if auth.uid() is null then
      raise exception 'Session requise pour créer une facture transport.'
        using errcode = '42501';
    end if;

    select p.role, p.scope
      into v_role, v_scope
    from public.profiles p
    where p.id = auth.uid()
      and p.actif is true;

    if not found
       or coalesce(v_scope, '') <> 'dcenergy'
       or v_role not in ('administrateur','dg','dga','comptable','comptabilite','daf') then
      raise exception 'Seule la Comptabilité ou la Direction peut créer une facture transport.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_transport_facture_insert on public.factures_transport;
create trigger guard_transport_facture_insert
before insert or update of ref, categorie
on public.factures_transport
for each row
execute function public.guard_transport_facture_insert();

create or replace function public.guard_transport_autorisation_insert()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_role text;
  v_scope text;
begin
  if coalesce(new.dossier_ref, '') like 'FT-%'
     or lower(coalesce(new.categorie, '')) = 'transport' then
    if auth.uid() is null then
      raise exception 'Session requise pour créer une autorisation de paiement transport.'
        using errcode = '42501';
    end if;

    select p.role, p.scope
      into v_role, v_scope
    from public.profiles p
    where p.id = auth.uid()
      and p.actif is true;

    if not found
       or coalesce(v_scope, '') <> 'dcenergy'
       or v_role not in ('administrateur','dg','dga','comptable','comptabilite','daf') then
      raise exception 'Seule la Comptabilité ou la Direction peut créer une autorisation de paiement transport.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_transport_autorisation_insert on public.autorisations_paiement;
create trigger guard_transport_autorisation_insert
before insert or update of dossier_ref, categorie
on public.autorisations_paiement
for each row
execute function public.guard_transport_autorisation_insert();

drop policy if exists commandes_clients_transport_facturation_update on public.commandes_clients;
create policy commandes_clients_transport_facturation_update
  on public.commandes_clients
  for update
  to authenticated
  using (
    coalesce(public.current_app_scope(), '') = 'dcenergy'
    and public.current_app_role() in (
      'administrateur',
      'dg',
      'dga',
      'comptable',
      'comptabilite',
      'daf'
    )
  )
  with check (
    coalesce(public.current_app_scope(), '') = 'dcenergy'
    and public.current_app_role() in (
      'administrateur',
      'dg',
      'dga',
      'comptable',
      'comptabilite',
      'daf'
    )
  );

commit;
