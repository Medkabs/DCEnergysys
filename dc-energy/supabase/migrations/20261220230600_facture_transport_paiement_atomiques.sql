create or replace function public.creer_facture_transport_atomique(
  p_facture jsonb,
  p_autorisation jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_commande public.commandes_clients%rowtype;
  v_citernes jsonb;
  v_bl jsonb;
  v_candidate jsonb;
  v_bl_interne_ref text;
  v_bl_index integer;
  v_ordinal integer;
  v_bl_count integer := 0;
  v_facture public.factures_transport%rowtype;
  v_autorisation public.autorisations_paiement%rowtype;
  v_bl_ref text;
  v_updated integer;
begin
  if jsonb_typeof(p_facture) is distinct from 'object'
     or jsonb_typeof(p_autorisation) is distinct from 'object' then
    raise exception 'Données manquantes pour la facturation transport.'
      using errcode = '22023';
  end if;

  if nullif(btrim(p_facture->>'ref'), '') is null
     or nullif(btrim(p_autorisation->>'ref'), '') is null
     or p_autorisation->>'dossier_ref' is distinct from p_facture->>'ref' then
    raise exception 'Références de facture et de paiement invalides.'
      using errcode = '22023';
  end if;

  if nullif(btrim(coalesce(p_facture->>'commande_id', '')), '') is null
     or nullif(btrim(coalesce(p_facture->>'bl_interne_ref', '')), '') is null then
    raise exception 'Commande ou référence interne du BL manquante.'
      using errcode = '22023';
  end if;

  v_bl_ref := nullif(btrim(p_facture->>'bl_ref'), '');
  if v_bl_ref is null then
    raise exception 'Référence du BL manquante.'
      using errcode = '22023';
  end if;

  v_bl_interne_ref := btrim(p_facture->>'bl_interne_ref');

  select c.*
    into v_commande
  from public.commandes_clients c
  where c.id = (p_facture->>'commande_id')::uuid
  for update;

  if not found then
    raise exception 'Commande introuvable pour le BL %.', v_bl_interne_ref
      using errcode = 'P0002';
  end if;

  if jsonb_typeof(v_commande.citernes) is distinct from 'array' then
    raise exception 'La commande ne contient pas de liste de BL valide.'
      using errcode = '22023';
  end if;

  v_citernes := v_commande.citernes;
  for v_candidate, v_ordinal in
    select value, ordinality::integer
    from jsonb_array_elements(v_citernes) with ordinality as bls(value, ordinality)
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
    raise exception 'Le BL % doit être livré avant sa facturation.', v_bl_interne_ref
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
  if p_facture->>'bl_ref' is distinct from v_bl_ref then
    raise exception 'La référence du BL ne correspond pas à la commande.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('dce:factures_transport:bl:' || v_bl_ref)
  );

  if exists (
    select 1
    from public.factures_transport ft
    where ft.bl_ref = v_bl_ref
      and coalesce(nullif(ft.filiale, ''), 'DC Energy') = 'DC Energy'
  ) then
    raise exception 'Une facture transport existe déjà pour le BL %.', v_bl_ref
      using errcode = '23505';
  end if;

  insert into public.factures_transport (
    ref, bl_ref, client, transporteur, montant, categorie,
    destination, quantite, prix_litre, filiale
  ) values (
    p_facture->>'ref',
    v_bl_ref,
    p_facture->>'client',
    p_facture->>'transporteur',
    nullif(p_facture->>'montant', '')::numeric,
    p_facture->>'categorie',
    p_facture->>'destination',
    nullif(p_facture->>'quantite', '')::numeric,
    nullif(p_facture->>'prix_litre', '')::numeric,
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
    nullif(p_autorisation->>'montant', '')::numeric,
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

  v_bl := v_bl || jsonb_build_object('factureTransportRef', v_facture.ref);
  v_citernes := jsonb_set(
    v_citernes,
    array[(v_bl_index - 1)::text],
    v_bl,
    false
  );
  update public.commandes_clients
  set citernes = v_citernes
  where id = v_commande.id;
  get diagnostics v_updated = row_count;

  if v_updated <> 1 then
    raise exception 'Impossible de lier la facture au BL %.', v_bl_interne_ref
      using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'facture', to_jsonb(v_facture),
    'autorisation', to_jsonb(v_autorisation)
  );
end;
$function$;

revoke all on function public.creer_facture_transport_atomique(jsonb, jsonb)
  from public, anon;
grant execute on function public.creer_facture_transport_atomique(jsonb, jsonb)
  to authenticated;