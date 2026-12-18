-- Facture transport client, générée à la livraison, encaissable seulement
-- après déclaration de paiement par le Commercial (même circuit que la facture client).
-- N'écrit pas factureTransportRef : ce champ reste celui de la facture fournisseur.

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
  v_bl_ref text;
  v_cle text;
  v_existing public.creances%rowtype;
  v_destination text;
  v_qte numeric;
  v_prix numeric;
  v_prix_count integer;
  v_montant numeric;
  v_client_id uuid;
  v_delai integer;
  v_today date;
  v_echeance text;
  v_ref text;
  v_seq bigint;
  v_count integer;
begin
  v_actor := public.dce_require_client_creance_role(array[
    'commercial', 'comptable', 'comptabilite', 'daf',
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

  v_bl_ref := nullif(btrim(coalesce(p_bl_interne_ref, '')), '');

  if v_bl_ref is not null then
    select value into v_bl
    from jsonb_array_elements(coalesce(v_cmd.citernes, '[]'::jsonb))
    where value->>'ref' = v_bl_ref
    limit 1;

    if v_bl is null then
      return jsonb_build_object('success', false, 'message', 'BL introuvable sur la commande.');
    end if;
    if coalesce(v_bl->>'statut', '') is distinct from 'livree'
       and coalesce(v_bl->>'livre', '') is distinct from 'true' then
      return jsonb_build_object('success', false, 'message', 'La facture transport ne se génère qu''après la livraison du BL.');
    end if;

    v_qte := public.dce_parse_litres(coalesce(nullif(v_bl->>'quantiteLivree', ''), v_bl->>'quantite'));
    v_destination := coalesce(
      nullif(btrim(v_bl->>'destinationLivree'), ''),
      nullif(btrim(v_cmd.destination), '')
    );
    v_cle := v_cmd.id::text || ':' || v_bl_ref || ':transport';
  else
    if v_cmd.statut is distinct from 'livree' then
      return jsonb_build_object('success', false, 'message', 'La facture transport ne se génère qu''après la livraison de la commande.');
    end if;
    v_bl_ref := v_cmd.ref;
    v_qte := v_cmd.quantite;
    v_destination := nullif(btrim(v_cmd.destination), '');
    v_cle := v_cmd.id::text || ':commande:transport';
  end if;

  select cr.* into v_existing
  from public.creances cr
  where cr.bl_cle = v_cle
     or (
       lower(coalesce(cr.produit, '')) = 'transport'
       and cr.bl_ref = v_bl_ref
       and cr.client = v_cmd.client
       and coalesce(nullif(cr.filiale, ''), 'DC Energy') = 'DC Energy'
     )
  order by case when cr.bl_cle = v_cle then 0 else 1 end, cr.created_at
  limit 1;

  if v_existing.id is not null then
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

  select count(*) into v_count
  from public.clients cl
  where cl.nom = v_cmd.client
    and cl.filiale = 'DC Energy';
  if v_count is distinct from 1 then
    return jsonb_build_object('success', false, 'message', 'Client introuvable ou ambigu pour la facture transport.');
  end if;

  select cl.id into v_client_id
  from public.clients cl
  where cl.nom = v_cmd.client
    and cl.filiale = 'DC Energy'
  for update;

  select ct.delai_paiement_jours into v_delai
  from public.contrats ct
  where ct.client = v_cmd.client
    and ct.statut = 'signe'
    and coalesce(ct.type, 'client') = 'client'
    and coalesce(nullif(ct.filiale, ''), 'DC Energy') = 'DC Energy'
    and ct.delai_paiement_jours is not null
  order by ct.created_at desc
  limit 1;

  if v_delai is null then
    select cl.echeance_jours into v_delai
    from public.clients cl
    where cl.id = v_client_id;
  end if;
  v_delai := coalesce(v_delai, 30);
  v_today := (now() at time zone 'Africa/Conakry')::date;
  v_echeance := to_char(v_today + v_delai, 'DD/MM/YYYY');

  perform pg_advisory_xact_lock(hashtext('dce:creances:FC-2026'));
  select coalesce(max((substring(cr.ref from '^FC-2026-([0-9]+)$'))::bigint), 0) + 1
    into v_seq
  from public.creances cr
  where cr.ref ~ '^FC-2026-[0-9]+$';
  v_ref := 'FC-2026-' || lpad(v_seq::text, 4, '0');

  insert into public.creances (
    ref, client, client_id, filiale, date_facturation, echeance,
    montant, retard, statut, produit, quantite, prix_unitaire,
    destination, bl_ref, bl_cle
  ) values (
    v_ref, v_cmd.client, v_client_id, coalesce(nullif(v_cmd.filiale, ''), 'DC Energy'),
    v_today, v_echeance, v_montant, 0, 'a_facturer',
    'Transport', v_qte, v_prix,
    v_destination, v_bl_ref, v_cle
  );

  update public.clients
  set encours = coalesce(encours, 0) + v_montant
  where id = v_client_id;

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
