-- La facture transport est une facture fournisseur, générée à la livraison.
-- Elle attend son paiement dans les Achats. Elle n'est pas une créance client.

create or replace function public.dce_generer_facture_transport_bl(
  p_commande_id uuid,
  p_bl_interne_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_cmd public.commandes_clients%rowtype;
  v_bl jsonb;
  v_bl_index integer;
  v_bl_ref text;
  v_bl_officiel text;
  v_existing public.factures_transport%rowtype;
  v_destination text;
  v_qte numeric;
  v_prix numeric;
  v_prix_count integer;
  v_montant numeric;
  v_transporteur text;
  v_ref text;
  v_seq bigint;
  v_citernes jsonb;
begin
  v_actor := public.dce_require_client_creance_role(array[
    'commercial', 'comptable', 'comptabilite', 'daf', 'achats',
    'operations', 'directeur_operations', 'transitaire'
  ]);

  if p_commande_id is null then
    return jsonb_build_object('success', false, 'message', 'Commande manquante.');
  end if;

  select c.* into v_cmd
  from public.commandes_clients c
  where c.id = p_commande_id
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if v_cmd.id is null then
    return jsonb_build_object('success', false, 'message', 'Commande client DC Energy introuvable.');
  end if;

  if lower(coalesce(v_cmd.transporteur, '')) = 'client' then
    return jsonb_build_object(
      'success', false,
      'message', 'Le client organise lui-même le transport : aucune facture fournisseur à générer.'
    );
  end if;

  v_bl_ref := nullif(btrim(coalesce(p_bl_interne_ref, '')), '');
  v_citernes := coalesce(v_cmd.citernes, '[]'::jsonb);

  if v_bl_ref is not null then
    select value, ordinality::integer
      into v_bl, v_bl_index
    from jsonb_array_elements(v_citernes) with ordinality as bls(value, ordinality)
    where value->>'ref' = v_bl_ref
    limit 1;

    if v_bl is null then
      return jsonb_build_object('success', false, 'message', 'BL introuvable sur la commande.');
    end if;
    if coalesce(v_bl->>'statut', '') is distinct from 'livree'
       and coalesce(v_bl->>'livre', '') is distinct from 'true' then
      return jsonb_build_object('success', false, 'message', 'La facture transport ne se génère qu''après la livraison du BL.');
    end if;

    v_bl_officiel := coalesce(nullif(btrim(v_bl->>'numeroBLReel'), ''), v_bl_ref);
    v_qte := public.dce_parse_litres(coalesce(nullif(v_bl->>'quantiteLivree', ''), v_bl->>'quantite'));
    v_destination := coalesce(
      nullif(btrim(v_bl->>'destinationLivree'), ''),
      nullif(btrim(v_cmd.destination), '')
    );
    v_transporteur := coalesce(
      nullif(btrim(v_bl->>'transporteurNom'), ''),
      nullif(btrim(v_cmd.transporteur_nom), ''),
      case when lower(coalesce(v_cmd.transporteur, '')) = 'kourako' then 'Transport interne' else null end
    );

    if nullif(btrim(v_bl->>'factureTransportRef'), '') is not null then
      return jsonb_build_object(
        'success', true,
        'already_exists', true,
        'facture_ref', v_bl->>'factureTransportRef'
      );
    end if;
  else
    if v_cmd.statut is distinct from 'livree' then
      return jsonb_build_object('success', false, 'message', 'La facture transport ne se génère qu''après la livraison de la commande.');
    end if;
    v_bl_ref := v_cmd.ref;
    v_bl_officiel := v_cmd.ref;
    v_qte := v_cmd.quantite;
    v_destination := nullif(btrim(v_cmd.destination), '');
    v_transporteur := coalesce(
      nullif(btrim(v_cmd.transporteur_nom), ''),
      case when lower(coalesce(v_cmd.transporteur, '')) = 'kourako' then 'Transport interne' else null end
    );
  end if;

  select ft.* into v_existing
  from public.factures_transport ft
  where coalesce(nullif(ft.filiale, ''), 'DC Energy') = 'DC Energy'
    and (
      ft.bl_ref = v_bl_ref
      or ft.bl_ref = v_bl_officiel
    )
  order by ft.created_at
  limit 1;

  if v_existing.id is not null then
    if v_bl_index is not null then
      v_bl := v_bl || jsonb_build_object('factureTransportRef', v_existing.ref);
      v_citernes := jsonb_set(v_citernes, array[(v_bl_index - 1)::text], v_bl, false);
      update public.commandes_clients
      set citernes = v_citernes
      where id = v_cmd.id;
    end if;
    return jsonb_build_object(
      'success', true,
      'already_exists', true,
      'facture_ref', v_existing.ref
    );
  end if;

  if v_qte is null or v_qte <= 0 then
    return jsonb_build_object('success', false, 'message', 'Quantité livrée invalide pour la facture transport.');
  end if;
  if v_destination is null then
    return jsonb_build_object('success', false, 'message', 'Destination manquante pour la facture transport.');
  end if;

  select count(distinct t.prix_gnf_litre), min(t.prix_gnf_litre)
    into v_prix_count, v_prix
  from public.tarifs_transport t
  where lower(btrim(coalesce(t.destination, ''))) = lower(v_destination)
    and t.prix_gnf_litre is not null
    and t.prix_gnf_litre > 0;

  if v_prix_count is distinct from 1 or v_prix is null then
    return jsonb_build_object(
      'success', false,
      'message', 'Aucun tarif transport unique pour la destination « ' || v_destination || ' ».'
    );
  end if;

  v_montant := round(v_prix * v_qte);
  if v_montant <= 0 then
    return jsonb_build_object('success', false, 'message', 'Montant de facture transport nul.');
  end if;

  perform pg_advisory_xact_lock(hashtext('dce:factures_transport:FT-2026'));
  select coalesce(max((substring(ft.ref from '^FT-2026-([0-9]+)$'))::bigint), 0) + 1
    into v_seq
  from public.factures_transport ft
  where ft.ref ~ '^FT-2026-[0-9]+$';
  v_ref := 'FT-2026-' || lpad(v_seq::text, 4, '0');

  insert into public.factures_transport (
    ref, bl_ref, client, transporteur, montant, categorie,
    destination, quantite, prix_litre, filiale
  ) values (
    v_ref, v_bl_officiel, v_cmd.client, v_transporteur, v_montant, 'transport',
    v_destination, v_qte, v_prix, coalesce(nullif(v_cmd.filiale, ''), 'DC Energy')
  );

  if v_bl_index is not null then
    v_bl := v_bl || jsonb_build_object('factureTransportRef', v_ref);
    v_citernes := jsonb_set(v_citernes, array[(v_bl_index - 1)::text], v_bl, false);
    update public.commandes_clients
    set citernes = v_citernes
    where id = v_cmd.id;
  end if;

  return jsonb_build_object(
    'success', true,
    'already_exists', false,
    'facture_ref', v_ref,
    'montant', v_montant
  );
end;
$$;

revoke all on function public.dce_generer_facture_transport_bl(uuid, text) from public, anon;
grant execute on function public.dce_generer_facture_transport_bl(uuid, text) to authenticated;
