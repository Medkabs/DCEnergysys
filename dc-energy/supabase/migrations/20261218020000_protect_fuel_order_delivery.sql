begin;

create or replace function public.guard_fuel_order_delivery_completion()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_bl jsonb;
  v_old_bl jsonb;
  v_bl_index bigint;
  v_quantity_text text;
  v_bl_quantity numeric;
  v_delivered_quantity numeric := 0;
  v_validate_capacity boolean := false;
begin
  if coalesce(new.filiale, '') not in ('', 'DC Energy')
     or not (
       lower(coalesce(new.objet, '')) like '%carburant%'
       or lower(coalesce(new.produit_carburant, '')) in ('gasoil', 'essence')
     ) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_validate_capacity := true;
  elsif new.citernes is distinct from old.citernes then
    v_validate_capacity := true;
  end if;

  if v_validate_capacity and new.citernes is not null then
    if jsonb_typeof(new.citernes) is distinct from 'array' then
      raise exception 'La liste des citernes doit être un tableau.';
    end if;

    for v_bl, v_bl_index in
      select value, ordinality
      from jsonb_array_elements(new.citernes)
        with ordinality as bls(value, ordinality)
    loop
      v_quantity_text := regexp_replace(
        btrim(coalesce(v_bl->>'quantite', '')),
        '[[:space:]]',
        '',
        'g'
      );

      if v_quantity_text <> '' then
        v_quantity_text := replace(v_quantity_text, ',', '.');
        if v_quantity_text !~ '^[0-9]+([.][0-9]+)?$' then
          raise exception 'La quantité prévue de chaque citerne doit être valide.';
        end if;

        v_bl_quantity := v_quantity_text::numeric;
        if v_bl_quantity <= 0 or v_bl_quantity > 40000 then
          raise exception 'Une citerne doit contenir entre 1 et 40 000 litres.';
        end if;
      end if;

      v_quantity_text := regexp_replace(
        btrim(coalesce(v_bl->>'quantiteLivree', '')),
        '[[:space:]]',
        '',
        'g'
      );

      if v_quantity_text <> '' then
        v_quantity_text := replace(v_quantity_text, ',', '.');
        if v_quantity_text !~ '^[0-9]+([.][0-9]+)?$' then
          raise exception 'La quantité réellement livrée de chaque BL doit être valide.';
        end if;

        v_bl_quantity := v_quantity_text::numeric;
        if v_bl_quantity <= 0 or v_bl_quantity > 40000 then
          raise exception 'La quantité livrée par citerne doit être comprise entre 1 et 40 000 litres.';
        end if;

        if v_bl->>'livre' is distinct from 'true'
           or (
             v_bl->>'statut' is not null
             and v_bl->>'statut' is distinct from 'livree'
           ) then
          raise exception 'Une quantité réellement livrée ne peut être enregistrée que sur un BL livré.';
        end if;
      elsif v_bl->>'livre' = 'true' or v_bl->>'statut' = 'livree' then
        v_old_bl := null;
        if tg_op = 'UPDATE' and jsonb_typeof(old.citernes) = 'array' then
          v_old_bl := old.citernes -> (v_bl_index - 1)::int;
        end if;

        if v_old_bl->>'ref' is distinct from v_bl->>'ref'
           or v_old_bl->>'livre' is distinct from 'true'
           or (
             v_old_bl->>'statut' is not null
             and v_old_bl->>'statut' is distinct from 'livree'
           )
           or nullif(v_old_bl->>'quantiteLivree', '') is not null then
          raise exception 'La quantité réellement livrée doit être saisie pour chaque nouveau BL livré.';
        end if;
      end if;
    end loop;
  end if;

  if new.statut is distinct from 'livree' then
    return new;
  end if;

  if jsonb_typeof(new.citernes) is distinct from 'array' then
    raise exception 'La commande carburant ne peut être livrée sans ses BL.';
  end if;

  if jsonb_array_length(new.citernes) = 0 then
    raise exception 'La commande carburant ne peut être livrée sans ses BL.';
  end if;

  if new.quantite is null or new.quantite <= 0 then
    raise exception 'La quantité commandée doit être renseignée pour clôturer une commande carburant.';
  end if;

  for v_bl, v_bl_index in
    select value
         , ordinality
    from jsonb_array_elements(new.citernes)
      with ordinality as bls(value, ordinality)
  loop
    if jsonb_typeof(v_bl) is distinct from 'object'
       or v_bl->>'livre' is distinct from 'true'
       or (
         v_bl->>'statut' is not null
         and v_bl->>'statut' is distinct from 'livree'
       )
       or nullif(btrim(v_bl->>'dateLivraison'), '') is null
       or nullif(btrim(v_bl->>'blSigneUrl'), '') is null then
      raise exception 'Tous les BL de la commande carburant doivent être livrés et signés.';
    end if;

    v_quantity_text := regexp_replace(
      btrim(coalesce(v_bl->>'quantite', '')),
      '[[:space:]]',
      '',
      'g'
    );

    if v_quantity_text <> '' then
      v_quantity_text := replace(v_quantity_text, ',', '.');

      if v_quantity_text !~ '^[0-9]+([.][0-9]+)?$' then
        raise exception
          'La quantité prévue du BL % doit être comprise entre 1 et 40 000 litres.',
          coalesce(v_bl->>'ref', v_bl->>'numero', 'inconnu');
      end if;

      v_bl_quantity := v_quantity_text::numeric;
      if v_bl_quantity <= 0 or v_bl_quantity > 40000 then
        raise exception
          'La quantité prévue du BL % doit être comprise entre 1 et 40 000 litres.',
          coalesce(v_bl->>'ref', v_bl->>'numero', 'inconnu');
      end if;
    end if;

    v_quantity_text := regexp_replace(
      btrim(coalesce(v_bl->>'quantiteLivree', '')),
      '[[:space:]]',
      '',
      'g'
    );
    v_quantity_text := replace(v_quantity_text, ',', '.');

    if v_quantity_text = '' and tg_op = 'UPDATE'
       and jsonb_typeof(old.citernes) = 'array' then
      v_old_bl := old.citernes -> (v_bl_index - 1)::int;

      if v_old_bl->>'ref' = v_bl->>'ref'
         and v_old_bl->>'livre' = 'true'
         and (
           v_old_bl->>'statut' is null
           or v_old_bl->>'statut' = 'livree'
         ) then
        v_quantity_text := regexp_replace(
          btrim(coalesce(
            nullif(v_old_bl->>'quantiteLivree', ''),
            v_old_bl->>'quantite',
            ''
          )),
          '[[:space:]]',
          '',
          'g'
        );
        v_quantity_text := replace(v_quantity_text, ',', '.');
      end if;
    end if;

    -- Older delivered BLs predate quantiteLivree; retain their prior planned-quantity basis.
    if v_quantity_text !~ '^[0-9]+([.][0-9]+)?$' then
      raise exception 'Chaque BL doit avoir une quantité livrée valide.';
    end if;

    v_bl_quantity := v_quantity_text::numeric;
    if v_bl_quantity <= 0 then
      raise exception 'Chaque BL doit avoir une quantité livrée supérieure à zéro.';
    end if;
    if v_bl_quantity > 40000 then
      raise exception
        'La quantité livrée du BL % dépasse la limite de 40 000 litres.',
        coalesce(v_bl->>'ref', v_bl->>'numero', 'inconnu');
    end if;

    v_delivered_quantity := v_delivered_quantity + v_bl_quantity;
  end loop;

  if v_delivered_quantity < new.quantite then
    raise exception
      'Quantité livrée insuffisante : % sur % commandés.',
      v_delivered_quantity,
      new.quantite;
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_guard_fuel_order_delivery_completion
on public.commandes_clients;

create trigger trg_guard_fuel_order_delivery_completion
before insert or update of statut, citernes, quantite, produit_carburant, objet, filiale
on public.commandes_clients
for each row
execute function public.guard_fuel_order_delivery_completion();

revoke all on function public.guard_fuel_order_delivery_completion()
from public, anon, authenticated;

commit;
