-- Encaissement client : un ou plusieurs chèques, paiement partiel possible.
-- Chaque nouveau chèque doit avoir un numéro, un montant et une preuve physique.
-- Un seul chèque reste accepté au format précédent.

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
  v_item jsonb;
  v_piece jsonb;
  v_path text;
  v_amount numeric;
  v_cheque_amount numeric;
  v_cheque_number text;
  v_sum numeric := 0;
  v_remaining numeric;
  v_count integer := 0;
begin
  v_actor := public.dce_require_client_creance_role(array['commercial']);

  select c.*
  into v_creance
  from public.creances c
  where c.ref = p_ref
    and coalesce(nullif(c.filiale, ''), 'DC Energy') = 'DC Energy'
  for update;

  if not found then
    raise exception 'Facture client DC Energy introuvable.'
      using errcode = 'P0002';
  end if;

  if v_creance.statut not in ('a_facturer', 'a_echoir') then
    raise exception 'Cette facture ne peut pas recevoir de déclaration de paiement.'
      using errcode = '22023';
  end if;

  if v_creance.paiement_signale_at is not null then
    raise exception 'Un paiement est déjà en attente de confirmation Comptable.'
      using errcode = '23505';
  end if;

  v_amount := round(coalesce(p_montant, 0));

  v_remaining := greatest(
    0,
    round(coalesce(v_creance.montant, 0) - coalesce(v_creance.montant_encaisse, 0))
  );

  if v_amount <= 0 or v_amount > v_remaining then
    raise exception 'Le montant signalé doit être positif et ne peut pas dépasser le solde de la facture.'
      using errcode = '22023';
  end if;

  if nullif(p_preuve, '') is null then
    raise exception 'Le chèque signé est obligatoire.'
      using errcode = '22023';
  end if;

  v_proof := p_preuve::jsonb;

  -- Ancien format : un seul chèque, conservé pour compatibilité.
  if jsonb_typeof(v_proof) = 'object' then
    v_path := v_proof->>'url';

    if nullif(v_proof->>'name', '') is null
       or v_path is null
       or left(v_path, length('preuves-paiement-clients/')) <> 'preuves-paiement-clients/'
       or not exists (
         select 1
         from storage.objects o
         where o.bucket_id = 'documents'
           and o.name = v_path
       ) then
      raise exception 'Le chèque signé fourni est absent ou invalide.'
        using errcode = '22023';
    end if;

  -- Nouveau format : plusieurs chèques.
  elsif jsonb_typeof(v_proof) = 'array' then

    if jsonb_array_length(v_proof) < 1 then
      raise exception 'Au moins un chèque est obligatoire.'
        using errcode = '22023';
    end if;

    for v_item in
      select value
      from jsonb_array_elements(v_proof)
    loop
      v_count := v_count + 1;

      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'Chaque chèque doit être fourni sous forme de données valides.'
          using errcode = '22023';
      end if;

      -- Numéro obligatoire pour chaque chèque du nouveau format.
      v_cheque_number := nullif(btrim(v_item->>'numero'), '');

      if v_cheque_number is null then
        raise exception 'Le numéro de chaque chèque est obligatoire.'
          using errcode = '22023';
      end if;

      v_cheque_amount := round(
        coalesce((v_item->>'montant')::numeric, 0)
      );

      if v_cheque_amount <= 0 then
        raise exception 'Chaque chèque doit avoir un montant positif.'
          using errcode = '22023';
      end if;

      v_sum := v_sum + v_cheque_amount;

      v_piece := case
        when jsonb_typeof(v_item->'preuve') = 'object'
          then v_item->'preuve'
        when jsonb_typeof(v_item->'preuve') = 'string'
          then (v_item->>'preuve')::jsonb
        else null
      end;

      v_path := v_piece->>'url';

      if v_piece is null
         or jsonb_typeof(v_piece) <> 'object'
         or nullif(v_piece->>'name', '') is null
         or v_path is null
         or left(v_path, length('preuves-paiement-clients/')) <> 'preuves-paiement-clients/'
         or not exists (
           select 1
           from storage.objects o
           where o.bucket_id = 'documents'
             and o.name = v_path
         ) then
        raise exception 'La preuve physique du chèque % est obligatoire ou invalide.',
          v_cheque_number
          using errcode = '22023';
      end if;
    end loop;

    if v_sum <> v_amount then
      raise exception 'Le total des chèques doit correspondre au montant déclaré.'
        using errcode = '22023';
    end if;

  else
    raise exception 'Le chèque signé fourni est absent ou invalide.'
      using errcode = '22023';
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

revoke all on function public.signaler_paiement_creance(text, numeric, text)
from public, anon;

grant execute on function public.signaler_paiement_creance(text, numeric, text)
to authenticated;
