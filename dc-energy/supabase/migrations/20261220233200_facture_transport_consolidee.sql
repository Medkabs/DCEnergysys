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
  v_item jsonb;
  v_commande_id uuid;
  v_commande public.commandes_clients%rowtype;
  v_citernes jsonb;
  v_candidate jsonb;
  v_bl jsonb;
  v_bl_interne_ref text;
  v_bl_ref text;
  v_bl_refs text[];
  v_bl_index integer;
  v_bl_count integer;
  v_ordinal integer;
  v_qty_text text;
  v_requested_qty numeric;
  v_actual_qty numeric;
  v_total_qty numeric := 0;
  v_price numeric;
  v_invoice_qty numeric;
  v_amount numeric;
  v_authorization_amount numeric;
  v_expected_bl_refs text;
  v_updated integer;
  v_facture public.factures_transport%rowtype;
  v_autorisation public.autorisations_paiement%rowtype;
begin
  if jsonb_typeof(p_facture) is distinct from 'object'
     or jsonb_typeof(p_autorisation) is distinct from 'object' then
    raise exception 'Données manquantes pour la facturation transport.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(p_bls) is distinct from 'array' then
    raise exception 'La sélection des BL est invalide.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_bls) = 0 then
    raise exception 'Sélectionnez au moins un BL à facturer.'
      using errcode = '22023';
  end if;

  if nullif(btrim(p_facture->>'ref'), '') is null
     or nullif(btrim(p_autorisation->>'ref'), '') is null
     or p_autorisation->>'dossier_ref' is distinct from p_facture->>'ref' then
    raise exception 'Références de facture et de paiement invalides.'
      using errcode = '22023';
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_bls)
  loop
    if jsonb_typeof(v_item) is distinct from 'object'
       or nullif(btrim(v_item->>'commande_id'), '') is null
       or nullif(btrim(v_item->>'bl_interne_ref'), '') is null
       or nullif(btrim(v_item->>'bl_ref'), '') is null then
      raise exception 'Une commande ou une référence de BL est manquante.'
        using errcode = '22023';
    end if;

    v_qty_text := regexp_replace(
      btrim(coalesce(v_item->>'quantite', '')),
      '[[:space:]]',
      '',
      'g'
    );
    v_qty_text := replace(v_qty_text, ',', '.');

    if v_qty_text is null
       or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'Quantité livrée invalide pour le BL %.',
        btrim(v_item->>'bl_interne_ref')
        using errcode = '22023';
    end if;

    if v_qty_text::numeric <= 0 then
      raise exception 'Quantité livrée invalide pour le BL %.',
        btrim(v_item->>'bl_interne_ref')
        using errcode = '22023';
    end if;

    perform (v_item->>'commande_id')::uuid;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_bls) as bl(value)
    group by
      (value->>'commande_id')::uuid,
      btrim(value->>'bl_interne_ref')
    having count(*) > 1
  ) then
    raise exception 'La sélection contient plusieurs fois le même BL interne.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_bls) as bl(value)
    group by btrim(value->>'bl_ref')
    having count(*) > 1
  ) then
    raise exception 'La sélection contient plusieurs fois le même numéro de BL.'
      using errcode = '22023';
  end if;

  select array_agg(bl_ref order by bl_ref collate "C")
    into v_bl_refs
  from (
    select distinct btrim(value->>'bl_ref') as bl_ref
    from jsonb_array_elements(p_bls) as bl(value)
  ) as refs;

  select string_agg(bl_ref, ' + ' order by bl_ref collate "C")
    into v_expected_bl_refs
  from unnest(v_bl_refs) as refs(bl_ref);

  if p_facture->>'bl_ref' is distinct from v_expected_bl_refs then
    raise exception 'La liste des BL de la facture ne correspond pas à la sélection.'
      using errcode = '22023';
  end if;

  for v_commande_id in
    select distinct (value->>'commande_id')::uuid
    from jsonb_array_elements(p_bls) as bl(value)
    order by 1
  loop
    select c.*
      into v_commande
    from public.commandes_clients c
    where c.id = v_commande_id
    for update;

    if not found then
      raise exception 'Commande introuvable pour la facturation transport.'
        using errcode = 'P0002';
    end if;
  end loop;

  for v_bl_ref in
    select ref
    from unnest(v_bl_refs) as refs(ref)
    order by ref collate "C"
  loop
    perform pg_advisory_xact_lock(
      hashtext('dce:factures_transport:bl:' || v_bl_ref)
    );
  end loop;

  perform pg_advisory_xact_lock(
    hashtext('dce:factures_transport:ref:' || (p_facture->>'ref'))
  );
  perform pg_advisory_xact_lock(
    hashtext('dce:autorisations_paiement:ref:' || (p_autorisation->>'ref'))
  );

  if exists (
    select 1
    from public.factures_transport ft
    cross join lateral unnest(
      string_to_array(coalesce(ft.bl_ref, ''), ' + ')
    ) as existing(bl_ref)
    where coalesce(nullif(ft.filiale, ''), 'DC Energy') = 'DC Energy'
      and existing.bl_ref = any(v_bl_refs)
  ) then
    raise exception 'Une facture transport existe déjà pour au moins un BL sélectionné.'
      using errcode = '23505';
  end if;

  if exists (
    select 1
    from public.factures_transport ft
    where ft.ref = p_facture->>'ref'
  ) then
    raise exception 'La référence de facture % existe déjà.', p_facture->>'ref'
      using errcode = '23505';
  end if;

  if exists (
    select 1
    from public.autorisations_paiement ap
    where ap.ref = p_autorisation->>'ref'
  ) then
    raise exception 'La référence de paiement % existe déjà.', p_autorisation->>'ref'
      using errcode = '23505';
  end if;

  for v_commande_id in
    select distinct (value->>'commande_id')::uuid
    from jsonb_array_elements(p_bls) as bl(value)
    order by 1
  loop
    select c.*
      into v_commande
    from public.commandes_clients c
    where c.id = v_commande_id;

    if jsonb_typeof(v_commande.citernes) is distinct from 'array' then
      raise exception 'La commande ne contient pas de liste de BL valide.'
        using errcode = '22023';
    end if;

    v_citernes := v_commande.citernes;

    for v_item in
      select value
      from jsonb_array_elements(p_bls) as bl(value)
      where (value->>'commande_id')::uuid = v_commande_id
      order by btrim(value->>'bl_interne_ref') collate "C"
    loop
      v_bl_interne_ref := btrim(v_item->>'bl_interne_ref');
      v_bl := null;
      v_bl_index := null;
      v_bl_count := 0;

      for v_candidate, v_ordinal in
        select value, ordinality::integer
        from jsonb_array_elements(v_citernes)
          with ordinality as bls(value, ordinality)
      loop
        if v_candidate->>'ref' = v_bl_interne_ref then
          v_bl_count := v_bl_count + 1;
          v_bl := v_candidate;
          v_bl_index := v_ordinal;
        end if;
      end loop;

      if v_bl_count = 0 then
        raise exception 'BL % introuvable sur la commande.', v_bl_interne_ref
          using errcode = 'P0002';
      elsif v_bl_count > 1 then
        raise exception 'Plusieurs BL portent la référence %.', v_bl_interne_ref
          using errcode = '22023';
      end if;

      if coalesce(v_bl->>'statut', '') is distinct from 'livree'
         and coalesce(v_bl->>'livre', '') is distinct from 'true' then
        raise exception 'Le BL % doit être livré avant sa facturation.',
          v_bl_interne_ref
          using errcode = '22023';
      end if;

      if nullif(btrim(v_bl->>'factureTransportRef'), '') is not null then
        raise exception 'Le BL % possède déjà la facture %.',
          v_bl_interne_ref, v_bl->>'factureTransportRef'
          using errcode = '23505';
      end if;

      v_bl_ref := coalesce(
        nullif(btrim(v_bl->>'numeroBLReel'), ''),
        v_bl_interne_ref
      );

      if btrim(v_item->>'bl_ref') is distinct from v_bl_ref then
        raise exception 'La référence du BL % ne correspond pas à la commande.',
          v_bl_interne_ref
          using errcode = '22023';
      end if;

      v_qty_text := regexp_replace(
        btrim(coalesce(
          nullif(v_bl->>'quantiteLivree', ''),
          v_bl->>'quantite',
          ''
        )),
        '[[:space:]]',
        '',
        'g'
      );
      v_qty_text := replace(v_qty_text, ',', '.');

      if v_qty_text is null
         or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
        raise exception 'Quantité livrée invalide pour le BL %.',
          v_bl_interne_ref
          using errcode = '22023';
      end if;

      v_actual_qty := v_qty_text::numeric;
      v_qty_text := replace(
        regexp_replace(
          btrim(v_item->>'quantite'),
          '[[:space:]]',
          '',
          'g'
        ),
        ',',
        '.'
      );
      if v_qty_text is null
         or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
        raise exception 'Quantité livrée invalide pour le BL %.',
          v_bl_interne_ref
          using errcode = '22023';
      end if;
      v_requested_qty := v_qty_text::numeric;

      if v_actual_qty <= 0
         or v_actual_qty is distinct from v_requested_qty then
        raise exception 'La quantité livrée du BL % a changé. Actualisez la page.',
          v_bl_interne_ref
          using errcode = '22023';
      end if;

      v_total_qty := v_total_qty + v_actual_qty;
      v_bl := v_bl || jsonb_build_object(
        'factureTransportRef',
        p_facture->>'ref'
      );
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
    get diagnostics v_updated = row_count;

    if v_updated <> 1 then
      raise exception 'Impossible de lier la facture aux BL de la commande.'
        using errcode = 'P0002';
    end if;
  end loop;

  v_qty_text := replace(
    regexp_replace(
      btrim(coalesce(p_facture->>'quantite', '')),
      '[[:space:]]',
      '',
      'g'
    ),
    ',',
    '.'
  );
  if v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'La quantité totale de la facture est invalide.'
      using errcode = '22023';
  end if;
  v_invoice_qty := v_qty_text::numeric;

  v_qty_text := nullif(btrim(p_facture->>'prix_litre'), '');
  if v_qty_text is null or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'Le tarif transport est invalide.'
      using errcode = '22023';
  end if;
  v_price := v_qty_text::numeric;

  v_qty_text := nullif(btrim(p_facture->>'montant'), '');
  if v_qty_text is null or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'Le montant de la facture est invalide.'
      using errcode = '22023';
  end if;
  v_amount := v_qty_text::numeric;

  v_qty_text := nullif(btrim(p_autorisation->>'montant'), '');
  if v_qty_text is null or v_qty_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'Le montant de l''autorisation est invalide.'
      using errcode = '22023';
  end if;
  v_authorization_amount := v_qty_text::numeric;

  if v_invoice_qty is distinct from v_total_qty
     or v_price <= 0
     or v_amount <= 0
     or v_amount is distinct from round(v_price * v_total_qty)
     or v_authorization_amount is distinct from v_amount then
    raise exception 'Les quantités ou les montants de la facture ne correspondent pas aux BL sélectionnés.'
      using errcode = '22023';
  end if;

  insert into public.factures_transport (
    ref, bl_ref, client, transporteur, montant, categorie,
    destination, quantite, prix_litre, filiale
  ) values (
    p_facture->>'ref',
    v_expected_bl_refs,
    p_facture->>'client',
    p_facture->>'transporteur',
    v_amount,
    p_facture->>'categorie',
    p_facture->>'destination',
    v_total_qty,
    v_price,
    coalesce(nullif(p_facture->>'filiale', ''), 'DC Energy')
  )
  returning * into v_facture;

  insert into public.autorisations_paiement (
    ref, dossier_ref, fournisseur, filiale, categorie, montant, statut,
    jours, ecart, motif, pieces_jointes, numero_facture, date_emission,
    modalite_paiement, beneficiaire_adresse, emis_par
  ) values (
    p_autorisation->>'ref',
    p_autorisation->>'dossier_ref',
    p_autorisation->>'fournisseur',
    p_autorisation->>'filiale',
    p_autorisation->>'categorie',
    v_authorization_amount,
    p_autorisation->>'statut',
    nullif(p_autorisation->>'jours', '')::integer,
    nullif(p_autorisation->>'ecart', '')::numeric,
    p_autorisation->>'motif',
    coalesce(p_autorisation->'pieces_jointes', '[]'::jsonb),
    p_autorisation->>'numero_facture',
    (jsonb_populate_record(
      null::public.autorisations_paiement,
      p_autorisation
    )).date_emission,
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

revoke all on function public.creer_facture_transport_consolidee(jsonb, jsonb, jsonb)
  from public, anon;
grant execute on function public.creer_facture_transport_consolidee(jsonb, jsonb, jsonb)
  to authenticated;
