begin;

-- creances.bl_ref is the paper BL number, not a stable per-order identity.
-- clients.encours is a numeric column (see confirmer_encaissement_creance).
-- bl_cle is the new idempotency key: commandes_clients.id || ':' || citerne.ref.

alter table public.creances
  add column if not exists bl_cle text;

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

create or replace function public.facturer_livraison_bl_client(
  p_commande_ref text,
  p_bl_ref text,
  p_quantite_livree numeric,
  p_bl_signe_url text,
  p_destination_reelle text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor uuid;
  v_cmd public.commandes_clients%rowtype;
  v_count integer;
  v_citernes jsonb;
  v_bl jsonb;
  v_bl_index integer;
  v_seen integer;
  v_ord integer;
  v_cle text;
  v_existing public.creances%rowtype;
  v_bl_officiel text;
  v_scan text;
  v_qte numeric;
  v_qte_text text;
  v_deja numeric := 0;
  v_other jsonb;
  v_other_ref text;
  v_other_cle text;
  v_other_qty numeric;
  v_client_id uuid;
  v_delai integer;
  v_today date;
  v_echeance text;
  v_montant numeric;
  v_prix numeric;
  v_destination text;
  v_ref text;
  v_seq bigint;
  v_creance public.creances%rowtype;
  v_complete boolean;
  v_total_livre numeric;
  v_check jsonb;
  v_check_qty numeric;
  v_statut text;
  v_encours numeric;
  v_idempotent boolean := false;
begin
  v_actor := public.dce_require_client_creance_role(array[
    'commercial', 'comptable', 'comptabilite', 'daf',
    'operations', 'directeur_operations', 'transitaire'
  ]);

  if nullif(btrim(p_commande_ref), '') is null or nullif(btrim(p_bl_ref), '') is null then
    raise exception 'La commande et le BL sont obligatoires.'
      using errcode = '22023';
  end if;

  select count(*) into v_count
  from public.commandes_clients c
  where c.ref = btrim(p_commande_ref)
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy';

  if v_count = 0 then
    raise exception 'Commande client DC Energy introuvable.'
      using errcode = 'P0002';
  end if;
  if v_count > 1 then
    raise exception 'Plusieurs commandes portent la référence %.', btrim(p_commande_ref)
      using errcode = '21000';
  end if;

  select c.* into v_cmd
  from public.commandes_clients c
  where c.ref = btrim(p_commande_ref)
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not (
    lower(coalesce(v_cmd.objet, '')) like '%carburant%'
    or lower(coalesce(v_cmd.produit_carburant, '')) in ('gasoil', 'essence')
  ) then
    raise exception 'La facturation par BL concerne uniquement une commande carburant.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_cmd.citernes) is distinct from 'array' then
    raise exception 'La commande % n''a pas de BL.', v_cmd.ref
      using errcode = '22023';
  end if;

  v_citernes := v_cmd.citernes;
  v_bl := null;
  v_bl_index := null;
  v_seen := 0;
  for v_check, v_ord in
    select value, ordinality::integer
    from jsonb_array_elements(v_citernes) with ordinality as bls(value, ordinality)
  loop
    if v_check->>'ref' = btrim(p_bl_ref) then
      v_seen := v_seen + 1;
      v_bl := v_check;
      v_bl_index := v_ord;
    end if;
  end loop;

  if v_seen = 0 then
    raise exception 'BL % introuvable sur la commande %.', btrim(p_bl_ref), v_cmd.ref
      using errcode = 'P0002';
  end if;
  if v_seen > 1 then
    raise exception 'Plusieurs BL portent la référence % sur la commande %.', btrim(p_bl_ref), v_cmd.ref
      using errcode = '21000';
  end if;

  v_cle := v_cmd.id::text || ':' || btrim(p_bl_ref);
  v_bl_officiel := coalesce(nullif(btrim(v_bl->>'numeroBLReel'), ''), btrim(p_bl_ref));

  select cr.* into v_existing
  from public.creances cr
  where cr.bl_cle = v_cle
     or (
       cr.bl_cle is null
       and cr.ref = nullif(btrim(v_bl->>'factureClientRef'), '')
     )
     or (
       cr.bl_cle is null
       and cr.bl_ref = v_bl_officiel
       and cr.client = v_cmd.client
       and coalesce(nullif(cr.filiale, ''), 'DC Energy') = 'DC Energy'
     )
  order by case when cr.bl_cle = v_cle then 0 else 1 end, cr.created_at
  limit 1
  for update;

  v_today := (now() at time zone 'Africa/Conakry')::date;
  v_scan := coalesce(nullif(btrim(p_bl_signe_url), ''), nullif(btrim(v_bl->>'blSigneUrl'), ''));

  if v_existing.id is not null then
    v_idempotent := true;
    if v_existing.bl_cle is null then
      update public.creances
      set bl_cle = v_cle
      where id = v_existing.id
        and bl_cle is null;
      v_existing.bl_cle := v_cle;
    elsif v_existing.bl_cle is distinct from v_cle then
      raise exception 'Ce BL est déjà rattaché à une autre facture (%).', v_existing.ref
        using errcode = '23505';
    end if;

    v_qte := public.dce_parse_litres(coalesce(nullif(v_bl->>'quantiteLivree', ''), v_existing.quantite::text));
    if v_qte is null then
      v_qte := p_quantite_livree;
    end if;
    if v_qte is null or v_qte <= 0 or v_qte > 40000 then
      raise exception 'La quantité réellement livrée doit être comprise entre 1 et 40 000 litres.'
        using errcode = '22023';
    end if;
    if v_scan is null then
      raise exception 'Le scan du BL signé est obligatoire pour déclarer la livraison.'
        using errcode = '22023';
    end if;

    v_qte_text := v_qte::text;
    v_bl := v_bl || jsonb_build_object(
      'statut', 'livree',
      'livre', true,
      'dateLivraison', coalesce(nullif(btrim(v_bl->>'dateLivraison'), ''), v_today::text),
      'blSigneUrl', v_scan,
      'quantiteLivree', v_qte_text,
      'factureClientRef', v_existing.ref,
      'blCle', v_cle
    );
    if nullif(btrim(p_destination_reelle), '') is not null and nullif(btrim(v_bl->>'destinationLivree'), '') is null then
      v_bl := v_bl || jsonb_build_object(
        'destinationLivree', btrim(p_destination_reelle),
        'destinationConforme', btrim(p_destination_reelle) = coalesce(v_cmd.destination, '')
      );
    end if;
  else
    if v_bl->>'livre' is distinct from 'true'
       and coalesce(v_bl->>'statut', '') is distinct from 'livree'
       and coalesce(v_bl->>'statut', '') is distinct from 'chargee' then
      raise exception 'Le BL doit d''abord être marqué chargé avant de pouvoir être marqué livré.'
        using errcode = '22023';
    end if;

    v_qte := p_quantite_livree;
    if v_qte is null or v_qte <= 0 or v_qte > 40000 then
      raise exception 'La quantité réellement livrée doit être comprise entre 1 et 40 000 litres.'
        using errcode = '22023';
    end if;
    if v_cmd.quantite is null or v_cmd.quantite <= 0 then
      raise exception 'Facturation impossible : quantité commandée invalide pour %.', v_cmd.ref
        using errcode = '22023';
    end if;
    if v_scan is null then
      raise exception 'Le scan du BL signé est obligatoire pour déclarer la livraison.'
        using errcode = '22023';
    end if;

    for v_other in
      select value from jsonb_array_elements(v_citernes)
    loop
      v_other_ref := nullif(btrim(v_other->>'ref'), '');
      if v_other_ref is null or v_other_ref = btrim(p_bl_ref) then
        continue;
      end if;
      v_other_cle := v_cmd.id::text || ':' || v_other_ref;
      if exists (
        select 1
        from public.creances cr
        where cr.bl_cle = v_other_cle
           or (
             nullif(btrim(v_other->>'factureClientRef'), '') is not null
             and cr.ref = v_other->>'factureClientRef'
           )
      ) then
        v_other_qty := public.dce_parse_litres(
          coalesce(nullif(v_other->>'quantiteLivree', ''), nullif(v_other->>'quantite', ''))
        );
        if v_other_qty is null or v_other_qty <= 0 then
          raise exception 'Facturation impossible : le BL déjà facturé % n''a pas de quantité livrée valide.', v_other_ref
            using errcode = '22023';
        end if;
        v_deja := v_deja + v_other_qty;
      end if;
    end loop;

    if v_deja + v_qte > v_cmd.quantite then
      raise exception
        'Facturation impossible : quantité facturée % L supérieure à la quantité commandée % L.',
        v_deja + v_qte, v_cmd.quantite
        using errcode = '22023';
    end if;

    if coalesce(v_cmd.montant, 0) <= 0 then
      raise exception 'Facturation impossible : montant de commande nul pour %.', v_cmd.ref
        using errcode = '22023';
    end if;

    v_montant := round(v_cmd.montant * v_qte / v_cmd.quantite);
    if v_montant <= 0 then
      raise exception 'Facturation impossible : montant de facture nul pour %.', btrim(p_bl_ref)
        using errcode = '22023';
    end if;
    v_prix := round(v_montant / v_qte);

    select count(*) into v_count
    from public.clients cl
    where cl.nom = v_cmd.client
      and cl.filiale = 'DC Energy';
    if v_count = 0 then
      raise exception 'Facturation impossible : client « % » introuvable.', v_cmd.client
        using errcode = 'P0002';
    end if;
    if v_count > 1 then
      raise exception 'Facturation impossible : plusieurs clients portent le nom « % ».', v_cmd.client
        using errcode = '21000';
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
    v_echeance := to_char(v_today + v_delai, 'DD/MM/YYYY');

    v_destination := coalesce(
      nullif(btrim(p_destination_reelle), ''),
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
    )
    returning * into v_creance;

    v_qte_text := v_qte::text;
    v_bl := v_bl || jsonb_build_object(
      'statut', 'livree',
      'livre', true,
      'dateLivraison', v_today::text,
      'blSigneUrl', v_scan,
      'quantiteLivree', v_qte_text,
      'factureClientRef', v_ref,
      'blCle', v_cle
    );
    if nullif(btrim(p_destination_reelle), '') is not null then
      v_bl := v_bl || jsonb_build_object(
        'destinationLivree', btrim(p_destination_reelle),
        'destinationConforme', btrim(p_destination_reelle) = coalesce(v_cmd.destination, '')
      );
    end if;

    update public.clients
    set encours = coalesce(encours, 0) + v_montant
    where id = v_client_id
    returning encours into v_encours;

    v_existing := v_creance;
  end if;

  v_citernes := jsonb_set(v_citernes, array[(v_bl_index - 1)::text], v_bl, false);

  v_complete := jsonb_array_length(v_citernes) > 0;
  v_total_livre := 0;
  for v_check in
    select value from jsonb_array_elements(v_citernes)
  loop
    v_check_qty := public.dce_parse_litres(
      coalesce(nullif(v_check->>'quantiteLivree', ''), nullif(v_check->>'quantite', ''))
    );
    if v_check->>'livre' is distinct from 'true'
       or (v_check->>'statut' is not null and v_check->>'statut' is distinct from 'livree')
       or nullif(btrim(v_check->>'dateLivraison'), '') is null
       or nullif(btrim(v_check->>'blSigneUrl'), '') is null
       or v_check_qty is null
       or v_check_qty <= 0
       or v_check_qty > 40000 then
      v_complete := false;
    elsif v_complete then
      v_total_livre := v_total_livre + v_check_qty;
    end if;
  end loop;
  v_complete := v_complete and v_cmd.quantite is not null and v_cmd.quantite > 0 and v_total_livre >= v_cmd.quantite;

  if v_complete then
    v_statut := 'livree';
  elsif v_cmd.statut = 'livree' then
    v_statut := 'en_cours';
  else
    v_statut := v_cmd.statut;
  end if;

  update public.commandes_clients
  set citernes = v_citernes,
      statut = v_statut
  where id = v_cmd.id;

  if v_encours is null and v_existing.client is not null then
    select cl.encours into v_encours
    from public.clients cl
    where cl.nom = v_existing.client
      and cl.filiale = 'DC Energy'
    limit 1;
  end if;

  return jsonb_build_object(
    'success', true,
    'idempotent', v_idempotent,
    'actor_id', v_actor,
    'ref', v_existing.ref,
    'creance_id', v_existing.id,
    'montant', v_existing.montant,
    'quantite', v_existing.quantite,
    'prix_unitaire', v_existing.prix_unitaire,
    'echeance', v_existing.echeance,
    'date_facturation', v_existing.date_facturation,
    'statut_creance', v_existing.statut,
    'bl_ref', v_existing.bl_ref,
    'destination', v_existing.destination,
    'produit', v_existing.produit,
    'client_id', v_existing.client_id,
    'client', v_existing.client,
    'filiale', v_existing.filiale,
    'client_encours', v_encours,
    'commande_statut', v_statut,
    'commande_completee', v_complete,
    'citernes', v_citernes
  );
end;
$$;

revoke all on function public.dce_parse_litres(text) from public, anon, authenticated;
revoke all on function public.facturer_livraison_bl_client(text, text, numeric, text, text) from public, anon;
grant execute on function public.facturer_livraison_bl_client(text, text, numeric, text, text) to authenticated;

commit;
