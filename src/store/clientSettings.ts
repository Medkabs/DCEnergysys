/*
 * Paramètres PAR CLIENT — seuils d'engagement et de crédit, échéance, remise max, plafond de commande, gros compte.
 * Le seuil d'engagement n'est actif que s'il est personnalisé pour le client.
 */
import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, saveSetting } from "@/store/data";

export type ClientParamKey =
  | "seuilEngagement" | "seuilCredit" | "echeanceJours" | "remiseMaxPct" | "plafondCommande" | "grosCompteLitres" | "prixVenteGnflitre";

export interface ClientSeuils {
  seuilEngagement: number;
  seuilCredit: number;
  echeanceJours: number;
  remiseMaxPct: number;
  plafondCommande: number;
  grosCompteLitres: number;
  prixVenteGnflitre: number;
  /** Quels paramètres sont spécifiques à ce client (sinon : défaut global). */
  specifique: Record<ClientParamKey, boolean>;
}

/** Paramètres supplémentaires par client (stockés dans parametres_groupe → « clients_parametres », sans migration). */
export type ClientExtra = Partial<Record<"seuilEngagement" | "remiseMaxPct" | "plafondCommande" | "grosCompteLitres", number | null>> & {
  prixVenteGnflitre?: number | null;
  modifiePar?: string; modifieLe?: string;
};
export function clientExtra(nom: string): ClientExtra {
  return ((DATA as any).clientsParametres || {})[nom] || {};
}
export function saveClientExtra(nom: string, extra: ClientExtra) {
  const d = DATA as any;
  d.clientsParametres = { ...(d.clientsParametres || {}), [nom]: extra };
  commit();
  return saveSetting("clients_parametres", d.clientsParametres);
}

const num = (v: any): number | null => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

export function seuilsClient(nom: string): ClientSeuils {
  const cl: any = (DATA.clients || {})[nom] || {};
  const cfg = getAppConfig();
  const ex = clientExtra(nom);
  const eng = num(ex.seuilEngagement);
  const credit = num(cl.seuilCredit);
  const ech = num(cl.echeanceJours);
  const rem = num(ex.remiseMaxPct);
  const plaf = num(ex.plafondCommande);
  const gros = num(ex.grosCompteLitres);
  const prix = num(ex.prixVenteGnflitre);
  return {
    seuilEngagement: eng ?? 0,
    seuilCredit: credit ?? 0,
    echeanceJours: ech ?? (Number(cfg.echeanceClientJours) || 30),
    remiseMaxPct: rem ?? (Number(cfg.commercialRemiseMaxPct) || 5),
    plafondCommande: plaf ?? (Number(cfg.commercialPlafondCommande) || 0),
    grosCompteLitres: gros ?? (Number(cfg.grosClientSeuilLitres) || 0),
    prixVenteGnflitre: prix ?? 0,
    specifique: {
      seuilEngagement: eng != null, seuilCredit: credit != null, echeanceJours: ech != null,
      remiseMaxPct: rem != null, plafondCommande: plaf != null, grosCompteLitres: gros != null,
      prixVenteGnflitre: prix != null,
    },
  };
}

/** Vérifications d'une commande client contre les seuils DU CLIENT. */
export function controleSeuilsCommande(c: { client: string; montant: number }) {
  const cl: any = (DATA.clients || {})[c.client];
  const s = seuilsClient(c.client);

  const encours = Number(cl?.encours) || 0;
  const montant = Number(c.montant) || 0;

  const credit = Number(s.seuilCredit) || 0;

  const creanceDepassee =
    s.specifique.seuilCredit &&
    credit > 0 &&
    encours + montant > credit;

  const engagementDepasse =
    s.specifique.seuilEngagement &&
    s.seuilEngagement > 0 &&
    montant > s.seuilEngagement;

  return {
    ...s,
    seuilCredit: credit,
    encours,
    montant,
    creanceDepassee,
    engagementDepasse,
    depasse: creanceDepassee || engagementDepasse,
    reste: Math.max(0, credit - encours),
  };
}
