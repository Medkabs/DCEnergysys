-- Circuit factures, à exécuter une seule fois dans l'éditeur SQL Supabase.
-- 1. Facture client générée à la livraison du BL.
--    Elle facture le produit livré. Le transport n'est pas facturé au client.
-- 2. Facture transport fournisseur générée à la même livraison.
--    Elle va dans les Achats, où elle attend d'être payée.
--    Elle est aussi visible par le Comptable.
--    Le transport n'est pas facturé au client.
-- 3. Commercial : déclaration de paiement avec chèque signé.
-- 4. Comptable : encaissement verrouillé tant que le Commercial n'a pas déclaré,
--    puis confirmation après rapprochement bancaire avec le reçu de la Banque.

begin;

alter table public.creances
  add column if not exists bl_cle text,
  add column if not exists paiement_signale_at timestamptz,
  add column if not exists paiement_signale_par uuid references public.profiles(id) on delete set null,
  add column if not exists montant_paiement_signale numeric,
  add column if not exists preuve_paiement_signalee text,
  add column if not exists facture_imprimee_at timestamptz,
  add column if not exists recu_banque text,
  add column if not exists montant_encaisse numeric,
  add column if not exists historique_encaissements jsonb,
  add column if not exists piece_jointe_paiement text,
  add column if not exists date_encaissement date;

create unique index if not exists creances_bl_cle_unique
  on public.creances (bl_cle)
  where bl_cle is not null;

create or replace function public.dce_parse_litres(p_value text)
returns numeric
language plpgsql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_text text;
begin
  v_text := regexp_replace(btrim(coalesce(p_value, '')), '[[:space:]]', '', 'g');
  v_text := replace(v_text, ',', '.');
  if v_text !~ '^[0-9]+([.][0-9]+)?$' then
    return null;
  end if;
  return v_text::numeric;
end;
$$;

create or replace function public.dce_can_access_client_creances()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (
            p.scope = 'dcenergy'
            and p.role = any(array['commercial', 'comptable', 'comptabilite', 'daf']::text[])
          )
        )
    );
$$;

create or replace function public.dce_can_create_client_creances()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (
            p.scope = 'dcenergy'
            and p.role = any(array[
              'commercial', 'comptable', 'comptabilite', 'daf',
              'operations', 'directeur_operations', 'transitaire'
            ]::text[])
          )
        )
    );
$$;

create or replace function public.dce_can_report_client_payment()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (p.scope = 'dcenergy' and p.role = 'commercial')
        )
    );
$$;

create or replace function public.dce_can_confirm_client_encaissement()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (
            p.scope = 'dcenergy'
            and p.role = any(array['comptable', 'comptabilite', 'daf']::text[])
          )
        )
    );
$$;

create or replace function public.dce_require_client_creance_role(p_roles text[])
returns uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Session requise.' using errcode = '42501';
  end if;

  select p.* into v_profile
  from public.profiles p
  where p.id = auth.uid()
    and p.actif is true;

  if not found then
    raise exception 'Profil actif introuvable.' using errcode = '42501';
  end if;

  if v_profile.role = 'administrateur' then
    return v_profile.id;
  end if;

  if coalesce(v_profile.scope, '') <> 'dcenergy'
     or not (v_profile.role = any(p_roles)) then
    raise exception 'Cette action est réservée au service autorisé de DC Energy.'
      using errcode = '42501';
  end if;

  return v_profile.id;
end;
$$;

-- Facture client d'un BL déjà déclaré livré.
-- Elle porte le produit livré. Le transport n'est pas facturé au client.
create or replace function public.dce_generer_facture_client_bl(
  p_commande_id uuid,
  p_bl_interne_ref text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_cmd public.commandes_clients%rowtype;
  v_citernes jsonb;
  v_bl jsonb;
  v_bl_index integer;
  v_seen integer := 0;
  v_ord integer;
  v_cle text;
  v_existing public.creances%rowtype;
  v_bl_officiel text;
  v_scan text;
  v_qte numeric;
  v_deja numeric := 0;
  v_other jsonb;
  v_other_ref text;
  v_other_cle text;
  v_other_qty numeric;
  v_client_id uuid;
  v_count integer;
  v_delai integer;
  v_today date;
  v_echeance text;
  v_montant numeric;
  v_prix numeric;
  v_destination text;
  v_ref text;
  v_seq bigint;
begin
  v_actor := public.dce_require_client_creance_role(array[
    'commercial', 'comptable', 'comptabilite', 'daf',
    'operations', 'directeur_operations', 'transitaire'
  ]);

  if p_commande_id is null or nullif(btrim(p_bl_interne_ref), '') is null then
    return jsonb_build_object('success', false, 'message', 'La commande et le BL sont obligatoires.');
  end if;

  select c.* into v_cmd
  from public.commandes_clients c
  where c.id = p_commande_id
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if v_cmd.id is null then
    return jsonb_build_object('success', false, 'message', 'Commande client DC Energy introuvable.');
  end if;

  if jsonb_typeof(v_cmd.citernes) is distinct from 'array' then
    return jsonb_build_object('success', false, 'message', 'La commande n''a pas de BL.');
  end if;

  v_citernes := v_cmd.citernes;
  for v_bl, v_ord in
    select value, ordinality::integer
    from jsonb_array_elements(v_citernes) with ordinality as bls(value, ordinality)
  loop
    if v_bl->>'ref' = btrim(p_bl_interne_ref) then
      v_seen := v_seen + 1;
      v_bl_index := v_ord;
    end if;
  end loop;

  if v_seen = 0 then
    return jsonb_build_object('success', false, 'message', 'BL introuvable sur la commande.');
  end if;
  if v_seen > 1 then
    return jsonb_build_object('success', false, 'message', 'Plusieurs BL portent cette référence.');
  end if;

  select value into v_bl
  from jsonb_array_elements(v_citernes) with ordinality as bls(value, ordinality)
  where ordinality = v_bl_index;

  if coalesce(v_bl->>'statut', '') is distinct from 'livree'
     and coalesce(v_bl->>'livre', '') is distinct from 'true' then
    return jsonb_build_object('success', false, 'message', 'La facture client ne se génère qu''après la livraison du BL.');
  end if;

  v_cle := v_cmd.id::text || ':' || btrim(p_bl_interne_ref);
  v_bl_officiel := coalesce(nullif(btrim(v_bl->>'numeroBLReel'), ''), btrim(p_bl_interne_ref));
  v_scan := nullif(btrim(v_bl->>'blSigneUrl'), '');
  v_qte := public.dce_parse_litres(coalesce(nullif(v_bl->>'quantiteLivree', ''), v_bl->>'quantite'));

  select cr.* into v_existing
  from public.creances cr
  where cr.bl_cle = v_cle
     or (cr.bl_cle is null and cr.ref = nullif(btrim(v_bl->>'factureClientRef'), ''))
  order by case when cr.bl_cle = v_cle then 0 else 1 end, cr.created_at
  limit 1
  for update;

  if v_existing.id is not null then
    if v_existing.bl_cle is null then
      update public.creances set bl_cle = v_cle where id = v_existing.id and bl_cle is null;
    end if;
    v_bl := v_bl || jsonb_build_object('factureClientRef', v_existing.ref, 'blCle', v_cle);
    v_citernes := jsonb_set(v_citernes, array[(v_bl_index - 1)::text], v_bl, false);
    update public.commandes_clients set citernes = v_citernes where id = v_cmd.id;
    return jsonb_build_object(
      'success', true,
      'already_exists', true,
      'facture_ref', v_existing.ref
    );
  end if;

  if v_qte is null or v_qte <= 0 or v_qte > 40000 then
    return jsonb_build_object('success', false, 'message', 'La quantité réellement livrée doit être comprise entre 1 et 40 000 litres.');
  end if;
  if v_scan is null then
    return jsonb_build_object('success', false, 'message', 'Le scan du BL signé est obligatoire pour facturer.');
  end if;
  if v_cmd.quantite is null or v_cmd.quantite <= 0 or coalesce(v_cmd.montant, 0) <= 0 then
    return jsonb_build_object('success', false, 'message', 'Facturation impossible : quantité ou montant de commande invalide.');
  end if;

  for v_other in select value from jsonb_array_elements(v_citernes)
  loop
    v_other_ref := nullif(btrim(v_other->>'ref'), '');
    if v_other_ref is null or v_other_ref = btrim(p_bl_interne_ref) then
      continue;
    end if;
    v_other_cle := v_cmd.id::text || ':' || v_other_ref;
    if exists (
      select 1 from public.creances cr
      where cr.bl_cle = v_other_cle
         or (nullif(btrim(v_other->>'factureClientRef'), '') is not null and cr.ref = v_other->>'factureClientRef')
    ) then
      v_other_qty := public.dce_parse_litres(coalesce(nullif(v_other->>'quantiteLivree', ''), nullif(v_other->>'quantite', '')));
      if v_other_qty is null or v_other_qty <= 0 then
        return jsonb_build_object('success', false, 'message', 'Facturation impossible : un BL déjà facturé n''a pas de quantité livrée valide.');
      end if;
      v_deja := v_deja + v_other_qty;
    end if;
  end loop;

  if v_deja + v_qte > v_cmd.quantite then
    return jsonb_build_object('success', false, 'message', 'Facturation impossible : quantité facturée supérieure à la quantité commandée.');
  end if;

  v_montant := round(v_cmd.montant * v_qte / v_cmd.quantite);
  if v_montant <= 0 then
    return jsonb_build_object('success', false, 'message', 'Facturation impossible : montant de facture nul.');
  end if;
  v_prix := round(v_montant / v_qte);

  select count(*) into v_count
  from public.clients cl
  where cl.nom = v_cmd.client and cl.filiale = 'DC Energy';
  if v_count is distinct from 1 then
    return jsonb_build_object('success', false, 'message', 'Facturation impossible : client introuvable ou ambigu.');
  end if;

  select cl.id into v_client_id
  from public.clients cl
  where cl.nom = v_cmd.client and cl.filiale = 'DC Energy'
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
    select cl.echeance_jours into v_delai from public.clients cl where cl.id = v_client_id;
  end if;
  v_delai := coalesce(v_delai, 30);
  v_today := (now() at time zone 'Africa/Conakry')::date;
  v_echeance := to_char(v_today + v_delai, 'DD/MM/YYYY');
  v_destination := coalesce(
    nullif(btrim(v_bl->>'destinationLivree'), ''),
    nullif(btrim(v_cmd.destination), '')
  );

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
    v_cmd.produit_carburant, v_qte, v_prix,
    v_destination, v_bl_officiel, v_cle
  );

  v_bl := v_bl || jsonb_build_object('factureClientRef', v_ref, 'blCle', v_cle);
  v_citernes := jsonb_set(v_citernes, array[(v_bl_index - 1)::text], v_bl, false);
  update public.commandes_clients set citernes = v_citernes where id = v_cmd.id;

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

-- Facture transport fournisseur.
-- Elle va dans les Achats pour le paiement, et reste visible par le Comptable.
-- Le transport n'est pas facturé au client.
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
    v_destination := coalesce(nullif(btrim(v_bl->>'destinationLivree'), ''), nullif(btrim(v_cmd.destination), ''));
    v_transporteur := coalesce(
      nullif(btrim(v_bl->>'transporteurNom'), ''),
      nullif(btrim(v_cmd.transporteur_nom), ''),
      case when lower(coalesce(v_cmd.transporteur, '')) = 'kourako' then 'Transport interne' else null end
    );

    if nullif(btrim(v_bl->>'factureTransportRef'), '') is not null then
      return jsonb_build_object('success', true, 'already_exists', true, 'facture_ref', v_bl->>'factureTransportRef');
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
    and (ft.bl_ref = v_bl_ref or ft.bl_ref = v_bl_officiel)
  order by ft.created_at
  limit 1;

  if v_existing.id is not null then
    if v_bl_index is not null then
      v_bl := v_bl || jsonb_build_object('factureTransportRef', v_existing.ref);
      v_citernes := jsonb_set(v_citernes, array[(v_bl_index - 1)::text], v_bl, false);
      update public.commandes_clients set citernes = v_citernes where id = v_cmd.id;
    end if;
    return jsonb_build_object('success', true, 'already_exists', true, 'facture_ref', v_existing.ref);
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
    update public.commandes_clients set citernes = v_citernes where id = v_cmd.id;
  end if;

  return jsonb_build_object('success', true, 'already_exists', false, 'facture_ref', v_ref, 'montant', v_montant);
end;
$$;

create or replace function public.signaler_paiement_creance(
  p_ref text,
  p_montant numeric,
  p_preuve text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_creance public.creances%rowtype;
  v_proof jsonb;
  v_path text;
  v_amount numeric;
  v_remaining numeric;
begin
  v_actor := public.dce_require_client_creance_role(array['commercial']);

  select c.* into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.' using errcode = 'P0002';
  end if;

  if v_creance.statut not in ('a_facturer', 'a_echoir') then
    raise exception 'Cette facture ne peut pas recevoir de déclaration de paiement.' using errcode = '22023';
  end if;

  if v_creance.paiement_signale_at is not null then
    raise exception 'Un paiement est déjà en attente de confirmation Comptable.' using errcode = '23505';
  end if;

  v_amount := round(coalesce(p_montant, 0));
  v_remaining := greatest(0, round(coalesce(v_creance.montant, 0) - coalesce(v_creance.montant_encaisse, 0)));
  if v_amount <= 0 or v_amount > v_remaining then
    raise exception 'Le montant signalé doit être positif et ne peut pas dépasser le solde de la facture.'
      using errcode = '22023';
  end if;

  if nullif(p_preuve, '') is null then
    raise exception 'Le chèque signé est obligatoire.' using errcode = '22023';
  end if;

  v_proof := p_preuve::jsonb;
  v_path := v_proof->>'url';
  if jsonb_typeof(v_proof) <> 'object'
     or nullif(v_proof->>'name', '') is null
     or v_path is null
     or left(v_path, length('preuves-paiement-clients/')) <> 'preuves-paiement-clients/'
     or not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'documents' and o.name = v_path
     ) then
    raise exception 'Le chèque signé fourni est absent ou invalide.' using errcode = '22023';
  end if;

  update public.creances
  set paiement_signale_at = now(),
      paiement_signale_par = v_actor,
      montant_paiement_signale = v_amount,
      preuve_paiement_signalee = p_preuve
  where id = v_creance.id
  returning * into v_creance;

  return jsonb_build_object(
    'success', true,
    'paiement_signale_at', v_creance.paiement_signale_at,
    'paiement_signale_par', v_creance.paiement_signale_par,
    'montant_paiement_signale', v_creance.montant_paiement_signale,
    'preuve_paiement_signalee', v_creance.preuve_paiement_signalee
  );
end;
$$;

drop function if exists public.confirmer_encaissement_creance(text);
drop function if exists public.confirmer_encaissement_creance(text, text);

create function public.confirmer_encaissement_creance(
  p_ref text,
  p_recu_banque text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_actor_name text;
  v_reporter_name text;
  v_creance public.creances%rowtype;
  v_amount numeric;
  v_total numeric;
  v_fully_paid boolean;
  v_next_status text;
  v_history jsonb;
  v_client_encours numeric;
  v_receipt jsonb;
  v_path text;
begin
  v_actor := public.dce_require_client_creance_role(array['comptable', 'comptabilite', 'daf']);

  select p.full_name into v_actor_name from public.profiles p where p.id = v_actor;

  select c.* into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.' using errcode = 'P0002';
  end if;

  if v_creance.paiement_signale_at is null
     or v_creance.montant_paiement_signale is null
     or v_creance.preuve_paiement_signalee is null then
    raise exception 'Aucun paiement justifié n''attend la confirmation Comptable.' using errcode = '22023';
  end if;

  if nullif(p_recu_banque, '') is null then
    raise exception 'Le reçu de la Banque est obligatoire pour encaisser.' using errcode = '22023';
  end if;

  v_receipt := p_recu_banque::jsonb;
  v_path := v_receipt->>'url';
  if jsonb_typeof(v_receipt) <> 'object'
     or nullif(v_receipt->>'name', '') is null
     or v_path is null
     or left(v_path, length('recus-banque-encaissement/')) <> 'recus-banque-encaissement/'
     or not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'documents' and o.name = v_path
     ) then
    raise exception 'Le reçu de la Banque fourni est absent ou invalide.' using errcode = '22023';
  end if;

  v_amount := round(v_creance.montant_paiement_signale);
  v_total := round(coalesce(v_creance.montant_encaisse, 0) + v_amount);
  if v_amount <= 0 or v_total > coalesce(v_creance.montant, 0) then
    raise exception 'Le paiement signalé ne correspond plus au solde de la facture.' using errcode = '22023';
  end if;

  v_fully_paid := v_total >= coalesce(v_creance.montant, 0);
  v_next_status := case when v_fully_paid then 'encaissee' else v_creance.statut end;

  select p.full_name into v_reporter_name
  from public.profiles p
  where p.id = v_creance.paiement_signale_par;

  v_history := coalesce(v_creance.historique_encaissements, '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object(
      'date', current_date::text,
      'montant', v_amount,
      'pieceJointe', v_creance.preuve_paiement_signalee,
      'recuBanque', p_recu_banque,
      'par', coalesce(v_actor_name, 'Comptabilité'),
      'signalePar', coalesce(v_reporter_name, v_creance.paiement_signale_par::text),
      'confirmePar', v_actor
    ));

  update public.creances
  set montant_encaisse = v_total,
      historique_encaissements = v_history,
      piece_jointe_paiement = preuve_paiement_signalee,
      recu_banque = p_recu_banque,
      statut = v_next_status,
      date_encaissement = case when v_fully_paid then current_date else date_encaissement end,
      retard = case when v_fully_paid then 0 else retard end,
      paiement_signale_at = null,
      paiement_signale_par = null,
      montant_paiement_signale = null,
      preuve_paiement_signalee = null
  where id = v_creance.id
  returning * into v_creance;

  if v_creance.client is not null then
    update public.clients
    set encours = greatest(0, coalesce(encours, 0) - v_amount)
    where nom = v_creance.client
    returning encours into v_client_encours;
  end if;

  return jsonb_build_object(
    'success', true,
    'statut', v_creance.statut,
    'montant_encaisse', v_creance.montant_encaisse,
    'historique_encaissements', v_creance.historique_encaissements,
    'piece_jointe_paiement', v_creance.piece_jointe_paiement,
    'recu_banque', v_creance.recu_banque,
    'date_encaissement', v_creance.date_encaissement,
    'retard', v_creance.retard,
    'client_encours', v_client_encours
  );
end;
$$;

create or replace function public.marquer_facture_client_imprimee(p_ref text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_creance public.creances%rowtype;
begin
  v_actor := public.dce_require_client_creance_role(array['comptable', 'comptabilite', 'daf']);

  select c.* into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.' using errcode = 'P0002';
  end if;

  if v_creance.statut not in ('a_facturer', 'a_echoir', 'encaissee') then
    raise exception 'Cette facture ne peut pas être imprimée.' using errcode = '22023';
  end if;

  update public.creances
  set facture_imprimee_at = coalesce(facture_imprimee_at, now()),
      statut = case when statut = 'a_facturer' then 'a_echoir' else statut end
  where id = v_creance.id
  returning * into v_creance;

  return jsonb_build_object(
    'success', true,
    'facture_imprimee_at', v_creance.facture_imprimee_at,
    'statut', v_creance.statut
  );
end;
$$;

revoke all on function public.dce_parse_litres(text) from public, anon, authenticated;
revoke all on function public.dce_can_create_client_creances() from public, anon, authenticated;
revoke all on function public.dce_require_client_creance_role(text[]) from public, anon, authenticated;
revoke all on function public.dce_can_confirm_client_encaissement() from public, anon, authenticated;
revoke all on function public.dce_can_access_client_creances() from public, anon;
revoke all on function public.dce_can_report_client_payment() from public, anon;
revoke all on function public.dce_generer_facture_client_bl(uuid, text) from public, anon;
revoke all on function public.dce_generer_facture_transport_bl(uuid, text) from public, anon;
revoke all on function public.signaler_paiement_creance(text, numeric, text) from public, anon;
revoke all on function public.confirmer_encaissement_creance(text, text) from public, anon;
revoke all on function public.marquer_facture_client_imprimee(text) from public, anon;

grant execute on function public.dce_can_access_client_creances() to authenticated;
grant execute on function public.dce_can_report_client_payment() to authenticated;
grant execute on function public.dce_generer_facture_client_bl(uuid, text) to authenticated;
grant execute on function public.dce_generer_facture_transport_bl(uuid, text) to authenticated;
grant execute on function public.signaler_paiement_creance(text, numeric, text) to authenticated;
grant execute on function public.confirmer_encaissement_creance(text, text) to authenticated;
grant execute on function public.marquer_facture_client_imprimee(text) to authenticated;

alter table public.creances enable row level security;

drop policy if exists creances_dce_sales_finance_read on public.creances;
create policy creances_dce_sales_finance_read
  on public.creances for select to authenticated
  using (
    public.dce_can_access_client_creances()
    and (filiale is null or btrim(filiale) = '' or filiale = 'DC Energy')
  );

drop policy if exists creances_dce_invoice_insert on public.creances;
create policy creances_dce_invoice_insert
  on public.creances for insert to authenticated
  with check (
    public.dce_can_create_client_creances()
    and (filiale is null or btrim(filiale) = '' or filiale = 'DC Energy')
  );

drop policy if exists creances_no_direct_update on public.creances;
create policy creances_no_direct_update
  on public.creances as restrictive for update to authenticated
  using (false)
  with check (false);

revoke update on public.creances from public, anon, authenticated;

drop policy if exists dce_client_payment_evidence_read on storage.objects;
create policy dce_client_payment_evidence_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and name like 'preuves-paiement-clients/%'
    and public.dce_can_access_client_creances()
  );

drop policy if exists dce_client_payment_evidence_read_guard on storage.objects;
create policy dce_client_payment_evidence_read_guard
  on storage.objects as restrictive for select to authenticated
  using (
    bucket_id <> 'documents'
    or name not like 'preuves-paiement-clients/%'
    or public.dce_can_access_client_creances()
  );

drop policy if exists dce_client_payment_evidence_insert on storage.objects;
create policy dce_client_payment_evidence_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and name like 'preuves-paiement-clients/%'
    and public.dce_can_report_client_payment()
  );

drop policy if exists dce_client_payment_evidence_insert_guard on storage.objects;
create policy dce_client_payment_evidence_insert_guard
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id <> 'documents'
    or name not like 'preuves-paiement-clients/%'
    or public.dce_can_report_client_payment()
  );

drop policy if exists dce_bank_receipt_read on storage.objects;
create policy dce_bank_receipt_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'documents'
    and name like 'recus-banque-encaissement/%'
    and public.dce_can_access_client_creances()
  );

drop policy if exists dce_bank_receipt_read_guard on storage.objects;
create policy dce_bank_receipt_read_guard
  on storage.objects as restrictive for select to authenticated
  using (
    bucket_id <> 'documents'
    or name not like 'recus-banque-encaissement/%'
    or public.dce_can_access_client_creances()
  );

drop policy if exists dce_bank_receipt_insert on storage.objects;
create policy dce_bank_receipt_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and name like 'recus-banque-encaissement/%'
    and public.dce_can_confirm_client_encaissement()
  );

drop policy if exists dce_bank_receipt_insert_guard on storage.objects;
create policy dce_bank_receipt_insert_guard
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id <> 'documents'
    or name not like 'recus-banque-encaissement/%'
    or public.dce_can_confirm_client_encaissement()
  );

-- La facture transport va dans les Achats et reste visible par le Comptable.
-- Le transport n'est pas facturé au client.
create or replace function public.dce_can_read_facture_transport()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.actif is true
        and (
          p.role = 'administrateur'
          or (
            p.scope = 'dcenergy'
            and p.role = any(array[
              'achats', 'comptable', 'comptabilite', 'daf',
              'dg', 'dga', 'operations', 'directeur_operations', 'controle'
            ]::text[])
          )
        )
    );
$$;

revoke all on function public.dce_can_read_facture_transport() from public, anon;
grant execute on function public.dce_can_read_facture_transport() to authenticated;

alter table public.factures_transport enable row level security;

drop policy if exists factures_transport_achats_comptable_read on public.factures_transport;
create policy factures_transport_achats_comptable_read
  on public.factures_transport for select to authenticated
  using (
    public.dce_can_read_facture_transport()
    and (filiale is null or btrim(filiale) = '' or filiale = 'DC Energy')
  );

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'factures_transport'
      and policyname = 'app_record_ownership_guard'
  ) then
    execute 'drop policy app_record_ownership_guard on public.factures_transport';
    execute $policy$
      create policy app_record_ownership_guard
        on public.factures_transport as restrictive for all to authenticated
        using (
          public.dce_can_read_facture_transport()
          or public.can_access_app_record(
            created_by_profile_id, 'factures_transport', null, filiale::text, last_action_by_profile_id
          )
        )
        with check (
          public.can_access_app_record(
            created_by_profile_id, 'factures_transport', null, filiale::text, last_action_by_profile_id
          )
        )
    $policy$;
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'factures_transport'
      and policyname = 'app_record_owner_read'
  ) then
    execute 'drop policy app_record_owner_read on public.factures_transport';
    execute $policy$
      create policy app_record_owner_read
        on public.factures_transport for select to authenticated
        using (
          public.dce_can_read_facture_transport()
          or public.can_access_app_record(
            created_by_profile_id, 'factures_transport', null, filiale::text, last_action_by_profile_id
          )
        )
    $policy$;
  end if;
end;
$$;

commit;
