import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { getAppConfig } from "@/store/appConfig";
import { DATA, commit, currentFiliale, refreshFournisseursTransport, useData } from "@/store/data";
import { currentPerson } from "@/store/session";
import { dbInsert } from "@/lib/db";
import { toast } from "@/lib/ui";
import { uploadAttachment } from "@/lib/documents";
import { fmtGNF, uid } from "@/lib/format";
import { FILIALE } from "@/lib/config";
import { FileDrop, MoneyInput } from "@/components/kit";
import { transporteurBloque } from "@/modules/achats";
import { transporteurDepasseSeuil, transporteurNbIncidents } from "@/modules/dg";
import { regimesActifs, valoriserCommande } from "@/lib/carburant";
import { ApercuValorisation } from "@/modules/finance/carburantViews";
import { currentIsDirector } from "@/store/positionAccess";
import { envoyerAuxRoles } from "@/app/Messagerie";
import { seuilsClient } from "@/store/clientSettings";

/*
 * Draft of the "Nouvelle commande client" form, kept at module level like the original `ccDraft`
 * so the form survives navigation. Transport value "kourako" = transport interne (stored value kept).
 */
function emptyDraft(): any {
  return {
    ref: "", numeroBlBc: "", clientMode: "existing", clientSelected: "", clientNew: "", filiale: currentFiliale() || "", type: "produit", objet: "", description: "",
    quantite: "", montant: "", dateSouhaitee: "", destination: "", lieuLivraison: "", regime: "", produitCarburant: "", transporteur: "kourako", transporteursNoms: [] as string[], chauffeur: "", camion: "",
    pieceJointe: "", uploading: false, errors: {} as Record<string, any>, success: null as string | null,
  };
}

function convertirNombre(valeur: unknown): number | null {
  if (valeur === null || valeur === undefined || valeur === "") {
    return null;
  }

  const nettoye = String(valeur)
    .trim()
    .replace(/[\s\u00A0\u202F]/g, "")
    .replace(",", ".");

  if (!/^\d+(\.\d+)?$/.test(nettoye)) {
    return null;
  }

  const nombre = Number(nettoye);

  return Number.isFinite(nombre) ? nombre : null;
}

export let ccDraft: any = emptyDraft();

let ccVersion = 0;
const ccListeners = new Set<() => void>();
function ccNotify() { ccVersion++; ccListeners.forEach((l) => l()); }
function useCcDraft() {
  useSyncExternalStore((l) => { ccListeners.add(l); return () => { ccListeners.delete(l); }; }, () => ccVersion);
  return ccDraft;
}

export function resetCcDraft() {
  ccDraft = emptyDraft();
  ccNotify();
}
/** Inputs are controlled, so the draft is always up to date (original read the DOM here). */
export function ccCapture() {}
export function ccSetField(key: string, val: any) {
  ccCapture();
  ccDraft[key] = val;
  if (ccDraft.errors[key]) delete ccDraft.errors[key];
  if (["quantite", "produitCarburant", "regime"].includes(key) && ccDraft.type === "produit") {
    const v = valoriserCommande({
      quantite: key === "quantite" ? val : ccDraft.quantite,
      produit: key === "produitCarburant" ? val : ccDraft.produitCarburant,
      regime: key === "regime" ? val : ccDraft.regime,
    });
    if (v.prixUnitaire > 0) {
      ccDraft.montant = String(v.montant);
      delete ccDraft.errors.montant;
    }
  }
  ccNotify();
}
export function ccToggleTransporteur(nom: string, checked: boolean) {
  ccCapture();
  ccDraft.transporteursNoms = ccDraft.transporteursNoms || [];
  if (checked) {
    if (!ccDraft.transporteursNoms.includes(nom)) ccDraft.transporteursNoms = [...ccDraft.transporteursNoms, nom];
  } else {
    ccDraft.transporteursNoms = ccDraft.transporteursNoms.filter((n: string) => n !== nom);
  }
  if (ccDraft.errors.transporteurNom) delete ccDraft.errors.transporteurNom;
  ccNotify();
}
export function ccIsFilialeCarburant(): boolean {
  const clientName = ccDraft.clientMode === "new" ? ccDraft.clientNew.trim() : ccDraft.clientSelected;
  const filiale = ccDraft.clientMode === "existing" && DATA.clients[clientName] ? DATA.clients[clientName].filiale : currentFiliale() || ccDraft.filiale;
  return filiale === FILIALE;
}
export async function ccFileChange(file: File | null | undefined) {
  ccCapture();
  if (!file) { ccDraft.pieceJointe = ""; ccNotify(); return; }
  ccDraft.uploading = true;
  ccNotify();
  ccDraft.pieceJointe = await uploadAttachment(file, "commandes-clients");
  ccDraft.uploading = false;
  ccNotify();
}
export function ccSubmit() {
  ccCapture();
  const errors: Record<string, any> = {};
  const refSaisie = (ccDraft.ref || "").trim();
  if (!refSaisie) errors.ref = true;
  else if ((DATA.commandesClients || []).some((c: any) => c.ref === refSaisie)) errors.ref = "doublon";
  const clientName = ccDraft.clientMode === "new" ? ccDraft.clientNew.trim() : ccDraft.clientSelected;
  if (!clientName) errors.client = true;
  const filiale = ccDraft.clientMode === "existing" && DATA.clients[clientName] ? DATA.clients[clientName].filiale : currentFiliale() || ccDraft.filiale;
  if (!filiale) errors.filiale = true;
  if (!ccDraft.objet.trim()) errors.objet = true;
  if (!ccDraft.description.trim()) errors.description = true;
  if (!ccDraft.quantite.trim()) errors.quantite = true;
  if (!ccDraft.montant.trim()) errors.montant = true;
  if (!ccDraft.dateSouhaitee) errors.dateSouhaitee = true;
  if (ccDraft.type === "produit" && !ccDraft.destination.trim()) errors.destination = true;
  if (ccDraft.type === "produit" && filiale === FILIALE && !ccDraft.produitCarburant) errors.produitCarburant = true;
  if (ccDraft.type === "produit" && ccDraft.transporteur === "client") {
    if (!ccDraft.chauffeur.trim()) errors.chauffeur = true;
    if (!ccDraft.camion.trim()) errors.camion = true;
  }
  if (ccDraft.type === "produit" && ccDraft.transporteur === "enregistre" && (!ccDraft.transporteursNoms || ccDraft.transporteursNoms.length === 0)) {
    errors.transporteurNom = true;
  }
  if (!ccDraft.pieceJointe) errors.pieceJointe = true;

  if (Object.keys(errors).length) { ccDraft.errors = errors; ccNotify(); return; }

  const ref = refSaisie;
  const d = ccDraft;
  const quantiteValidee = convertirNombre(d.quantite);
  const montantValide = convertirNombre(d.montant);
  if (quantiteValidee === null || quantiteValidee <= 0) {
    toast("Quantité invalide. Saisissez uniquement un nombre, sans unité.");
    return;
  }
  if (montantValide === null || montantValide <= 0) {
    toast("Montant invalide. Saisissez uniquement un nombre, sans devise.");
    return;
  }

  const produit = d.type === "produit";
  const montant = montantValide;
  const cfg = getAppConfig();
  const paramsClient = seuilsClient(clientName);
  const plafond = paramsClient.plafondCommande;
  const auDessusPlafond = plafond > 0 && montant > plafond;
  if (auDessusPlafond && !currentIsDirector()) {
    toast(`Montant ${fmtGNF(montant)} au-dessus du plafond de ce client (${fmtGNF(plafond)}) — le Directeur Commercial est notifié.`);
    void envoyerAuxRoles(["commercial"],
      `[Plafond commande] ${ref} — ${clientName}\nMontant ${fmtGNF(montant)} > plafond ${fmtGNF(plafond)}\nSaisi par ${currentPerson()} (employé commercial).`);
  }
  let remisePct = 0;
  if (produit && d.produitCarburant && d.regime) {
    const list = valoriserCommande({ quantite: quantiteValidee, produit: d.produitCarburant, regime: d.regime });
    if (list.montant > 0 && montant < list.montant) {
      remisePct = Math.round(((list.montant - montant) / list.montant) * 1000) / 10;
      const maxRemise = paramsClient.remiseMaxPct;
      if (remisePct > maxRemise && !currentIsDirector()) {
        toast(`Remise ${remisePct} % > plafond ${maxRemise} % — réservé au Directeur Commercial.`);
        return;
      }
    }
  }
  const newCC: any = {
    id: uid("vc"), ref, numeroBlBc: (d.numeroBlBc || "").trim() || null, client: clientName, filiale, type: d.type, objet: d.objet.trim(),
    description: d.description.trim(), quantite: quantiteValidee,
    regime: produit ? d.regime.trim() || null : null,
    produitCarburant: produit && filiale === FILIALE ? d.produitCarburant : null,
    destination: produit ? d.destination.trim() : "—",
    lieuLivraison: produit ? d.lieuLivraison.trim() || null : null,
    transporteur: produit ? d.transporteur : null,
    transporteursNoms: produit && d.transporteur === "enregistre" ? d.transporteursNoms : [],
    chauffeur: produit && d.transporteur === "client" ? d.chauffeur.trim() : null,
    camion: produit && d.transporteur === "client" ? d.camion.trim() : null,
    montant, statut: "attente_comptable_seuil", jours: 0, equipe: null, citernes: [], motif: null,
    pieceJointe: d.pieceJointe, saisieManuelle: true, dateCreation: DATA.today,
    creePar: currentPerson(),
    auDessusPlafondCommercial: auDessusPlafond || undefined,
    remisePctCommercial: remisePct > 0 ? remisePct : undefined,
  };
  DATA.commandesClients.push(newCC);

  resetCcDraft();
  ccDraft.success = ref;
  toast(`${ref} enregistrée pour ${clientName} — transmise à la Comptabilité pour vérification du seuil de créance.`);
  ccNotify();
  commit();
  dbInsert("commandes_clients", {
    ref, numero_bl_bc: newCC.numeroBlBc, client: newCC.client, filiale: newCC.filiale, type: newCC.type, objet: newCC.objet, description: newCC.description,
    quantite: quantiteValidee, regime: newCC.regime, produit_carburant: newCC.produitCarburant, destination: newCC.destination, lieu_livraison: newCC.lieuLivraison, transporteur: newCC.transporteur,
    transporteur_nom: (newCC.transporteursNoms || []).join(" | "), chauffeur: newCC.chauffeur, camion: newCC.camion, montant: montantValide, statut: "attente_comptable_seuil", jours: 0,
    equipe: null, citernes: [], motif: null, piece_jointe: newCC.pieceJointe, date_creation: newCC.dateCreation,
  }).then((inserted) => {
    if (inserted) { newCC.id = inserted.id; commit(); }
    else {
      DATA.commandesClients = (DATA.commandesClients || []).filter((x: any) => x !== newCC);
      toast(`Échec de l'enregistrement de ${ref} — réessaie de soumettre la commande.`);
      commit();
    }
  });
}

function Lbl({ children, err, style }: { children: ReactNode; err?: any; style?: any }) {
  return <div className="field-label" style={style}>{children} {err ? <span style={{ color: "var(--red)" }}>*</span> : null}</div>;
}
const errBorder = (e: any) => (e ? { borderColor: "var(--red)" } : undefined);
function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className={`btn ${active ? "gold" : "ghost"} sm`} onClick={onClick}>{children}</button>;
}

export function ViewCommercial_nouvelleCommande() {
  const data = useData();
  const d = useCcDraft();

  useEffect(() => {
    void refreshFournisseursTransport().then((ok) => {
      if (!ok) toast("Impossible de charger les transporteurs enregistrés.");
    });
  }, []);

  if (d.success) {
    return (
      <div className="panel" style={{ maxWidth: 520 }}>
        <div style={{ textAlign: "center", padding: "14px 10px" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "var(--green-bg)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px", color: "var(--green-dark)" }}>
            <CheckCircle2 size={24} />
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--text-3)", marginBottom: 6 }}>Commande enregistrée</div>
          <h3 style={{ margin: "0 0 6px" }}>{d.success}</h3>
          <div className="rowsub" style={{ marginBottom: 18 }}>Le bon de commande du client a été paramétré sur la plateforme, pièce jointe incluse.</div>
          <button className="btn gold" onClick={() => resetCcDraft()}>Nouvelle commande client</button>
        </div>
      </div>
    );
  }

  const err = d.errors || {};
  const clientsScoped = Object.entries(data.clients as Record<string, any>).filter(([, c]) => !currentFiliale() || c.filiale === currentFiliale());
  const input = (k: string) => ({ value: d[k] || "", onChange: (e: any) => ccSetField(k, e.target.value) });
  const carburant = ccIsFilialeCarburant();
  const destinations = [...new Set<string>((data.tarifsTransport || []).map((t: any) => t.destination))].sort();

  return (
    <div className="panel" style={{ maxWidth: 660 }}>
      <div className="panel-head"><h3>Nouvelle commande client</h3></div>
      <div className="rowsub" style={{ marginBottom: 16 }}>À défaut d'identifiants de connexion client, la Direction Commerciale saisit ici la commande reçue (email, WhatsApp, papier...) et joint une copie du bon de commande.</div>

      <div style={{ marginBottom: 14 }}>
        <Lbl err={err.client}>Client</Lbl>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <Choice active={d.clientMode === "existing"} onClick={() => ccSetField("clientMode", "existing")}>Client existant</Choice>
          <Choice active={d.clientMode === "new"} onClick={() => ccSetField("clientMode", "new")}>Nouveau client</Choice>
        </div>
        {d.clientMode === "existing" ? (
          <>
            <select className="field-input" style={errBorder(err.client)} value={d.clientSelected} onChange={(e) => ccSetField("clientSelected", e.target.value)}>
              <option value="" disabled>Sélectionner un client...</option>
              {clientsScoped.map(([name, c]) => <option key={name} value={name}>{name} — {c.filiale}</option>)}
            </select>
            <div className="rowsub" style={{ marginTop: 6 }}>Le profil doit exister — sinon créez-le dans « Profils clients ».</div>
          </>
        ) : (
          <input type="text" className="field-input" style={errBorder(err.client)} placeholder="Nom du nouveau client" {...input("clientNew")} />
        )}
      </div>

      <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
        <div>
          <Lbl err={err.ref}>Référence de la commande</Lbl>
          <input type="text" className="field-input" style={errBorder(err.ref)} placeholder="Ex : VT-2026-0012" {...input("ref")} />
          {err.ref === "doublon"
            ? <div className="rowsub" style={{ color: "var(--red)", marginTop: 4 }}>Cette référence existe déjà — choisis-en une autre.</div>
            : <div className="rowsub" style={{ marginTop: 4 }}>À saisir toi-même (plus de numérotation automatique).</div>}
        </div>
        <div>
          <Lbl>N° de bon de livraison / bon de commande</Lbl>
          <input type="text" className="field-input" placeholder="Ex : BL-0458 ou BC-0231" {...input("numeroBlBc")} />
        </div>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Lbl>Que commande le client ?</Lbl>
        <div style={{ display: "flex", gap: 8 }}>
          <Choice active={d.type === "produit"} onClick={() => ccSetField("type", "produit")}>Produit</Choice>
          <Choice active={d.type === "service"} onClick={() => ccSetField("type", "service")}>Service</Choice>
        </div>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Lbl err={err.objet}>Objet de la commande</Lbl>
        <input type="text" className="field-input" style={errBorder(err.objet)} placeholder="Ex : Carburant & lubrifiants" {...input("objet")} />
      </div>

      <div style={{ marginBottom: 14 }}>
        <Lbl err={err.description}>Description</Lbl>
        <textarea rows={3} className="field-input" style={errBorder(err.description)} placeholder="Détail de la commande" {...input("description")} />
      </div>

      <div className="r-grid" style={{ gap: 12, marginBottom: 14 }}>
        <div>
          <Lbl err={err.quantite}>Quantité</Lbl>
          <MoneyInput
            className="field-input"
            style={errBorder(err.quantite)}
            placeholder="Ex : 40 000 litres"
            value={d.quantite || ""}
            onValueChange={(value) => ccSetField("quantite", value)}
          />
        </div>
        <div>
          <Lbl err={err.dateSouhaitee}>Date souhaitée</Lbl>
          <input type="date" className="field-input" style={errBorder(err.dateSouhaitee)} {...input("dateSouhaitee")} />
        </div>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Lbl err={err.montant}>Montant estimé (GNF)</Lbl>
        <MoneyInput className="field-input" style={errBorder(err.montant)} placeholder="0" value={d.montant || ""} onValueChange={(value) => ccSetField("montant", value)} />
        {d.type === "produit" ? <ApercuValorisation quantite={d.quantite} produit={d.produitCarburant} regime={d.regime} destination={d.destination} /> : null}
      </div>

      {d.type === "produit" ? (
        <div style={{ marginBottom: 14, padding: 14, border: "1px solid var(--gray-200)", borderRadius: 8, background: "var(--gray-50)" }}>
          <div className="field-label" style={{ marginBottom: 10 }}>Destination &amp; transport</div>
          {carburant ? (
            <div style={{ marginBottom: 10 }}>
              <Lbl err={err.produitCarburant}>Produit</Lbl>
              <div style={{ display: "flex", gap: 8 }}>
                <Choice active={d.produitCarburant === "Gasoil"} onClick={() => ccSetField("produitCarburant", "Gasoil")}>Gasoil</Choice>
                <Choice active={d.produitCarburant === "Essence"} onClick={() => ccSetField("produitCarburant", "Essence")}>Essence</Choice>
              </div>
            </div>
          ) : null}
          <div style={{ marginBottom: 10 }}>
            <Lbl err={err.destination}>Destination (péréquation)</Lbl>
            <select className="field-input" style={errBorder(err.destination)} {...input("destination")}>
              <option value="" disabled>Sélectionner une destination...</option>
              {destinations.map((x) => <option key={x} value={x}>{x}</option>)}
              {(data.tarifsTransport || []).length === 0 ? <option value="__none__" disabled>Aucune destination enregistrée — voir la structure des prix (Comptabilité)</option> : null}
            </select>
          </div>
          <div style={{ marginBottom: 10 }}>
            <Lbl>Lieu de livraison (site choisi par le client)</Lbl>
            <input type="text" className="field-input" placeholder="Ex : Entrepôt SPIC, Boffa" {...input("lieuLivraison")} />
          </div>
          <div style={{ marginBottom: 10 }}>
            <Lbl>Régime (optionnel — carburant)</Lbl>
            <select className="field-input" value={d.regime} onChange={(e) => ccSetField("regime", e.target.value)}>
              <option value="">Sélectionner un régime…</option>
              {regimesActifs().map((r) => <option key={r.id} value={r.id}>{r.nom}</option>)}
            </select>
          </div>
          <div style={{ marginBottom: 10 }}>
            <Lbl>Qui assure le transport ?</Lbl>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Choice active={d.transporteur === "kourako"} onClick={() => ccSetField("transporteur", "kourako")}>Interne (à organiser)</Choice>
              <Choice active={d.transporteur === "client"} onClick={() => ccSetField("transporteur", "client")}>Le client lui-même</Choice>
              {carburant ? <Choice active={d.transporteur === "enregistre"} onClick={() => ccSetField("transporteur", "enregistre")}>Transporteur enregistré</Choice> : null}
            </div>
          </div>
          {d.transporteur === "client" ? (
            <div className="r-grid" style={{ gap: 12 }}>
              <div>
                <Lbl err={err.chauffeur}>Nom du chauffeur</Lbl>
                <input type="text" className="field-input" style={errBorder(err.chauffeur)} placeholder="Ex : Ousmane Bah" {...input("chauffeur")} />
              </div>
              <div>
                <Lbl err={err.camion}>Numéro du camion</Lbl>
                <input type="text" className="field-input" style={errBorder(err.camion)} placeholder="Ex : RC-1234-GN" {...input("camion")} />
              </div>
            </div>
          ) : null}
          {d.transporteur === "enregistre" ? (
            <div style={{ marginBottom: 10 }}>
              <Lbl err={err.transporteurNom}>Transporteur(s)</Lbl>
              <div className="rowsub" style={{ marginBottom: 6 }}>Coche plusieurs transporteurs si la commande est importante et qu'un seul ne peut pas tout assurer.</div>
              <div style={{ border: `1px solid ${err.transporteurNom ? "var(--red)" : "var(--gray-200)"}`, borderRadius: 8, padding: "8px 10px", maxHeight: 180, overflowY: "auto" }}>
                {(data.fournisseursTransport || []).length === 0 ? <div className="rowsub" style={{ color: "var(--red-dark)" }}>Aucun transporteur enregistré pour l'instant — enregistrez-en un d'abord, ou choisissez une autre option de transport.</div> : null}
                {(data.fournisseursTransport || []).map((t: any) => {
                  const nomComplet = `${t.nom}${t.prenom ? " " + t.prenom : ""}`;
                  const bloque = transporteurBloque(t);
                  const checked = (d.transporteursNoms || []).includes(nomComplet);
                  return (
                    <label key={t.id || nomComplet} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", opacity: bloque ? 0.5 : 1 }}>
                      <input type="checkbox" checked={checked} disabled={bloque} onChange={(e) => ccToggleTransporteur(nomComplet, e.target.checked)} style={{ width: 16, height: 16 }} />
                      <span>
                        {nomComplet}{bloque ? " — quitus fiscal expiré, indisponible" : ""}
                        {!bloque && transporteurDepasseSeuil(t) ? <> <span style={{ color: "var(--red-dark)", fontWeight: 700 }}>⚠ {transporteurNbIncidents(t)} incidents signalés</span></> : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div style={{ marginBottom: 18 }}>
        <Lbl err={err.pieceJointe}>Copie du bon de commande client</Lbl>
        <div style={err.pieceJointe ? { border: "1px solid var(--red)", borderRadius: 8 } : undefined}>
          <FileDrop
            folder="commandes-clients" value={d.pieceJointe}
            label={d.pieceJointe ? "Remplacer le fichier joint" : "Cliquer pour joindre le bon de commande (PDF, Word, Excel, CSV, photo…)"}
            onChange={(stored) => ccSetField("pieceJointe", stored)}
          />
        </div>
      </div>

      <button className="btn gold" onClick={ccSubmit} disabled={d.uploading}>Enregistrer la commande client</button>
    </div>
  );
}
