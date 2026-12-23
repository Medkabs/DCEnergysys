BEGIN;

CREATE OR REPLACE FUNCTION public.guard_client_fuel_order_until_loaded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_order record;
  v_tanker jsonb;
  v_quantity_text text;
  v_tanker_quantity numeric;
  v_ordered_quantity numeric;
  v_assigned_quantity numeric;
  v_tanker_status text;
  v_has_unloaded_tanker boolean;
BEGIN
  -- Ne concerne que les commandes de carburant DC Energy.
  IF coalesce(NEW.filiale, '') NOT IN ('', 'DC Energy')
     OR NEW.type IS DISTINCT FROM 'produit'
     OR (
       lower(coalesce(NEW.objet, '')) NOT LIKE '%carburant%'
       AND lower(coalesce(NEW.produit_carburant, ''))
           NOT IN ('gasoil', 'essence')
     )
     OR nullif(btrim(NEW.client), '') IS NULL
  THEN
    RETURN NEW;
  END IF;

  -- Sérialise les créations de commandes pour un même client.
  PERFORM pg_advisory_xact_lock(
    hashtext('dce:client-fuel-order:' || lower(btrim(NEW.client)))
  );

  FOR v_order IN
    SELECT c.ref, c.quantite, c.citernes
    FROM public.commandes_clients c
    WHERE lower(btrim(coalesce(c.client, ''))) =
          lower(btrim(NEW.client))
      AND coalesce(c.filiale, '') IN ('', 'DC Energy')
      AND c.type = 'produit'
      AND (
        lower(coalesce(c.objet, '')) LIKE '%carburant%'
        OR lower(coalesce(c.produit_carburant, ''))
           IN ('gasoil', 'essence')
      )
      AND coalesce(c.statut, '') NOT IN (
        'refusee_bc',
        'refusee_seuil',
        'refusee_dg',
        'rejetee_client'
      )
  LOOP
    v_ordered_quantity := coalesce(v_order.quantite, 0);
    v_assigned_quantity := 0;
    v_has_unloaded_tanker := false;

    IF jsonb_typeof(v_order.citernes) = 'array' THEN
      FOR v_tanker IN
        SELECT value
        FROM jsonb_array_elements(v_order.citernes)
      LOOP
        v_quantity_text := regexp_replace(
          btrim(coalesce(v_tanker->>'quantite', '')),
          '[[:space:]]',
          '',
          'g'
        );

        IF v_quantity_text = '' THEN
          CONTINUE;
        END IF;

        v_quantity_text := replace(v_quantity_text, ',', '.');

        IF v_quantity_text !~ '^[0-9]+([.][0-9]+)?$' THEN
          v_has_unloaded_tanker := true;
          CONTINUE;
        END IF;

        v_tanker_quantity := v_quantity_text::numeric;

        IF v_tanker_quantity <= 0 THEN
          CONTINUE;
        END IF;

        v_assigned_quantity :=
          v_assigned_quantity + v_tanker_quantity;

        -- Normalisation des éventuels accents.
        v_tanker_status := translate(
          lower(btrim(coalesce(v_tanker->>'statut', ''))),
          'éèêëàâäîïôöùûüç',
          'eeeeaaaiioouuuc'
        );

        -- Seuls ces statuts valident le chargement.
        IF v_tanker_status NOT IN (
          'chargee',
          'en_livraison',
          'livree'
        ) THEN
          v_has_unloaded_tanker := true;
        END IF;
      END LOOP;
    END IF;

    -- Une commande précédente doit être entièrement affectée
    -- et toutes ses citernes chargées.
    IF v_ordered_quantity <= 0
       OR v_assigned_quantity < v_ordered_quantity
       OR v_has_unloaded_tanker
    THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = format(
          'Commande carburant bloquée : la commande précédente %s n''est pas entièrement chargée. Affectez le reliquat à une citerne et marquez toutes les citernes « Chargé » avant d''enregistrer une nouvelle commande.',
          coalesce(v_order.ref, 'sans référence')
        );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_client_fuel_order_until_loaded
ON public.commandes_clients;

CREATE TRIGGER trg_guard_client_fuel_order_until_loaded
BEFORE INSERT ON public.commandes_clients
FOR EACH ROW
EXECUTE FUNCTION public.guard_client_fuel_order_until_loaded();

REVOKE ALL ON FUNCTION
  public.guard_client_fuel_order_until_loaded()
FROM public, anon, authenticated;

COMMIT;
