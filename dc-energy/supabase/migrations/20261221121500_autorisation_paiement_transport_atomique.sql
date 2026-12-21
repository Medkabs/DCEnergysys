create or replace function public.creer_autorisation_paiement_transport_atomique(
  p_autorisation jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_dossier_ref text;
  v_fournisseur text;
  v_filiale text;
  v_categorie text;
  v_motif text;
  v_emis_par text;
  v_pieces_jointes jsonb;
  v_montant_text text;
  v_montant numeric;
  v_max_numero bigint;
  v_ref text;
  v_existing public.autorisations_paiement%rowtype;
  v_autorisation public.autorisations_paiement%rowtype;
begin
  if jsonb_typeof(p_autorisation) is distinct from 'object' then
    raise exception 'Données manquantes pour la transmission de la facture transport.'
      using errcode = '22023';
  end if;

  v_dossier_ref := nullif(btrim(p_autorisation->>'dossier_ref'), '');
  v_fournisseur := nullif(btrim(p_autorisation->>'fournisseur'), '');
  v_filiale := coalesce(
    nullif(btrim(p_autorisation->>'filiale'), ''),
    'DC Energy'
  );
  v_categorie := coalesce(
    nullif(btrim(p_autorisation->>'categorie'), ''),
    'transport'
  );
  v_motif := nullif(btrim(p_autorisation->>'motif'), '');
  v_emis_par := nullif(btrim(p_autorisation->>'emis_par'), '');
  v_pieces_jointes := coalesce(
    p_autorisation->'pieces_jointes',
    '[]'::jsonb
  );
  v_montant_text := nullif(btrim(p_autorisation->>'montant'), '');

  if v_dossier_ref is null or v_fournisseur is null or v_motif is null then
    raise exception 'Facture, fournisseur ou motif manquant.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_pieces_jointes) is distinct from 'array' then
    raise exception 'La pièce jointe de la facture transport est invalide.'
      using errcode = '22023';
  end if;

  if v_montant_text is null
     or v_montant_text !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'Le montant de la facture transport est invalide.'
      using errcode = '22023';
  end if;

  v_montant := v_montant_text::numeric;
  if v_montant <= 0 then
    raise exception 'Le montant de la facture transport doit être positif.'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('dce:autorisations_paiement:transport:dossier:' || v_dossier_ref)
  );

  select ap.*
    into v_existing
  from public.autorisations_paiement ap
  where ap.dossier_ref = v_dossier_ref
  order by ap.created_at
  limit 1;

  if found then
    return jsonb_build_object(
      'created', false,
      'autorisation', to_jsonb(v_existing)
    );
  end if;

  perform pg_advisory_xact_lock(
    hashtext('dce:autorisations_paiement:ref:AP-2026-')
  );

  select coalesce(
      max(substring(ap.ref from '^AP-2026-([0-9]+)$')::bigint),
      0
    )
    into v_max_numero
  from public.autorisations_paiement ap
  where ap.ref ~ '^AP-2026-[0-9]+$';

  v_ref := 'AP-2026-' || lpad((v_max_numero + 1)::text, 4, '0');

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
    emis_par
  ) values (
    v_ref,
    v_dossier_ref,
    v_fournisseur,
    v_filiale,
    v_categorie,
    v_montant,
    'attente_controle_interne',
    0,
    0,
    v_motif,
    v_pieces_jointes,
    v_emis_par
  )
  returning * into v_autorisation;

  return jsonb_build_object(
    'created', true,
    'autorisation', to_jsonb(v_autorisation)
  );
end;
$function$;

revoke all on function public.creer_autorisation_paiement_transport_atomique(jsonb)
  from public, anon;
grant execute on function public.creer_autorisation_paiement_transport_atomique(jsonb)
  to authenticated;
