do $$
declare
  v_postes jsonb := $seed$
[
  {
    "id": "droits_douane",
    "label": "Droits de porte (Taxe d'entreposage, Droit de Douane, RTL, RCE, Prélèvement communautaire, Centime additionnel)",
    "ayantDroit": "Direction Générale des Douanes",
    "parRegime": {
      "ttc_reseau": 172.72,
      "ttc_hors_reseau": 172.72,
      "exonere_soutage_local": 2206.06,
      "minier": 827.74,
      "ambassades": 2177.77,
      "soutage_intl": 96.68,
      "edg": 100.30,
      "seg": 288.05,
      "produits_saisis": 2181.93
    },
    "essence": {
      "ttc_reseau": 1380.33,
      "ambassades": 1797.98,
      "produits_saisis": 1801.65
    }
  },
  {
    "id": "rer",
    "label": "Redevance d'Entretien Routier (RER)",
    "ayantDroit": "Fonds d'Entretien Routier (FER)",
    "parRegime": {
      "ttc_reseau": 500,
      "ttc_hors_reseau": 500,
      "exonere_soutage_local": 500,
      "minier": 500,
      "ambassades": 500,
      "soutage_intl": 500,
      "edg": 500,
      "seg": 500,
      "produits_saisis": 0
    }
  },
  {
    "id": "perequation",
    "label": "Péréquation transport",
    "ayantDroit": "Fonds de péréquation transport",
    "parRegime": {
      "ttc_reseau": 550,
      "ttc_hors_reseau": 550,
      "exonere_soutage_local": 450,
      "minier": 1000,
      "ambassades": 450,
      "soutage_intl": 450,
      "edg": 590,
      "seg": 590,
      "produits_saisis": 0
    }
  },
  {
    "id": "fonds_reserve",
    "label": "Fonds de réserve (Apurement)",
    "ayantDroit": "Fonds de réserve national",
    "parRegime": {
      "ttc_reseau": 19,
      "ttc_hors_reseau": 177,
      "exonere_soutage_local": 177,
      "minier": 177,
      "ambassades": 177,
      "soutage_intl": 177,
      "edg": 177,
      "seg": 177,
      "produits_saisis": 0
    }
  },
  {
    "id": "gaz_butane",
    "label": "Appui à la promotion du Gaz butane",
    "ayantDroit": "Fonds Gaz Butane",
    "parRegime": {
      "ttc_reseau": 5,
      "ttc_hors_reseau": 147,
      "exonere_soutage_local": 147,
      "minier": 147,
      "ambassades": 147,
      "soutage_intl": 147,
      "edg": 147,
      "seg": 147,
      "produits_saisis": 0
    }
  },
  {
    "id": "marge_distributeur",
    "label": "Marge distributeur",
    "ayantDroit": "DC Energy (conservé — non reversé)",
    "parRegime": {
      "ttc_reseau": 555,
      "ttc_hors_reseau": 555,
      "exonere_soutage_local": 555,
      "minier": 555,
      "ambassades": 555,
      "soutage_intl": 555,
      "edg": 555,
      "seg": 555,
      "produits_saisis": 0
    }
  },
  {
    "id": "marge_detail",
    "label": "Marge détail (réseau uniquement)",
    "ayantDroit": "Détaillants stations-service",
    "parRegime": {
      "ttc_reseau": 300,
      "ttc_hors_reseau": 0,
      "exonere_soutage_local": 0,
      "minier": 0,
      "ambassades": 0,
      "soutage_intl": 0,
      "edg": 0,
      "seg": 0,
      "produits_saisis": 0
    }
  }
]
$seed$::jsonb;
  v_regimes jsonb := $seed$
[
  {"id": "ttc_reseau", "nom": "Réseau TTC", "essence": null, "gasoil": null},
  {"id": "ttc_hors_reseau", "nom": "Réseau Hors TTC", "essence": null, "gasoil": null},
  {"id": "exonere_soutage_local", "nom": "Exonéré soutage local", "essence": null, "gasoil": null},
  {"id": "minier", "nom": "Minier", "essence": null, "gasoil": null},
  {"id": "ambassades", "nom": "Ambassades", "essence": null, "gasoil": null},
  {"id": "soutage_intl", "nom": "Soutage international", "essence": null, "gasoil": null},
  {"id": "edg", "nom": "EDG", "essence": null, "gasoil": null},
  {"id": "seg", "nom": "SEG", "essence": null, "gasoil": null},
  {"id": "produits_saisis", "nom": "Produits saisis", "essence": null, "gasoil": null}
]
$seed$::jsonb;
  v_structure jsonb;
begin
  insert into public.parametres_groupe (cle, valeur)
  values (
    'dce_structure_prix_carburant',
    jsonb_build_object(
      'moisEnCours', '',
      'dateEffet', '',
      'regimes', v_regimes,
      'postesAyantsDroit', v_postes
    )::text
  )
  on conflict (cle) do nothing;

  select coalesce(nullif(btrim(valeur), '')::jsonb, '{}'::jsonb)
  into v_structure
  from public.parametres_groupe
  where cle = 'dce_structure_prix_carburant'
  for update;

  if jsonb_typeof(v_structure) is distinct from 'object' then
    v_structure := '{}'::jsonb;
  end if;

  if jsonb_typeof(v_structure -> 'regimes') is distinct from 'array' then
    v_structure := jsonb_set(v_structure, '{regimes}', v_regimes, true);
  elsif jsonb_array_length(v_structure -> 'regimes') = 0 then
    v_structure := jsonb_set(v_structure, '{regimes}', v_regimes, true);
  end if;

  if jsonb_typeof(v_structure -> 'postesAyantsDroit') is distinct from 'array' then
    v_structure := jsonb_set(v_structure, '{postesAyantsDroit}', v_postes, true);
  elsif jsonb_array_length(v_structure -> 'postesAyantsDroit') = 0 then
    v_structure := jsonb_set(v_structure, '{postesAyantsDroit}', v_postes, true);
  end if;

  update public.parametres_groupe
  set valeur = v_structure::text
  where cle = 'dce_structure_prix_carburant';
end;
$$;
