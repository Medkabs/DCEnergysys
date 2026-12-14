import { useEffect, useState } from "react";
import { closeModal, Modal, toast } from "@/lib/ui";
import { dbInsert, sb } from "@/lib/db";
import { DATA } from "@/store/data";
import {
  changeOwnPassword, changerMotDePasseAvecCode, definirMotDePasseApresLien, envoyerCodeMotDePasse,
  restoreSession, useSession,
} from "@/store/session";
import { ouvrirConversation } from "./Messagerie";

type Onglet = "ancien" | "code" | "rh";

const STATUT_DEMANDE: Record<string, string> = {
  en_attente_rh: "En attente des RH",
  transmis_admin: "Transmise à l'administrateur",
  rejete: "Rejetée par les RH",
  traite: "Traitée — mot de passe défini par l'administrateur",
};

function ChampMdp({ label, value, onChange, auto = "new-password", onEnter }: { label: string; value: string; onChange: (v: string) => void; auto?: string; onEnter?: () => void }) {
  return (
    <div className="field" style={{ marginTop: 10 }}>
      <label className="field-label">{label}</label>
      <input type="password" className="field-input" autoComplete={auto} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && onEnter) onEnter(); }} />
    </div>
  );
}

/** Admin: own password without current password or email code. Everyone else: three options. */
export function ChangePasswordModal() {
  const { role, profile } = useSession();
  const isAdmin = role?.roleBase === "administrateur";
  const email = profile?.email || "";
  const [onglet, setOnglet] = useState<Onglet>("ancien");
  const [ancien, setAncien] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [code, setCode] = useState("");
  const [codeEnvoye, setCodeEnvoye] = useState(false);
  const [message, setMessage] = useState("");
  const [mesDemandes, setMesDemandes] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const chargerDemandes = async () => {
    if (!profile?.id) return;
    const { data } = await sb.from("password_reset_requests").select("*").eq("profile_id", profile.id).order("created_at", { ascending: false }).limit(5);
    setMesDemandes(data || []);
  };
  useEffect(() => { if (onglet === "rh") void chargerDemandes(); }, [onglet]);

  const changerOnglet = (o: Onglet) => { setOnglet(o); setErr(""); setPw(""); setPw2(""); };

  const fini = () => { closeModal(); toast("Mot de passe mis à jour ✓", "success"); };

  const validerAncien = async () => {
    setErr(""); setBusy(true);
    const e = await changeOwnPassword(isAdmin ? "" : ancien, pw, pw2);
    setBusy(false);
    if (e) setErr(e); else fini();
  };
  const envoyerCode = async () => {
    setErr(""); setBusy(true);
    const e = await envoyerCodeMotDePasse(email);
    setBusy(false);
    if (e) { setErr(e); return; }
    setCodeEnvoye(true);
    toast(`E-mail envoyé à ${email}.`, "success");
  };
  const validerCode = async () => {
    setErr(""); setBusy(true);
    const e = await changerMotDePasseAvecCode(email, code, pw, pw2);
    setBusy(false);
    if (e) setErr(e); else fini();
  };
  const contacterRH = async () => {
    if (!profile?.id) return;
    const enCours = mesDemandes.find((d) => d.statut === "en_attente_rh" || d.statut === "transmis_admin");
    const rh = (DATA.profilesComptes || []).find((c: any) => c.role === "rh" && c.actif !== false && c.id !== profile.id);
    if (!enCours) {
      setBusy(true);
      const ins = await dbInsert("password_reset_requests", {
        profile_id: profile.id, nom: profile.full_name || email, email, message: message.trim() || null,
      });
      setBusy(false);
      if (!ins) return;
      toast("Demande envoyée aux RH.", "success");
    }
    closeModal();
    if (rh) ouvrirConversation(rh.id);
    else toast("Aucun compte RH actif dans la messagerie — la demande reste visible des RH dans « Demandes de mot de passe ».");
  };

  if (isAdmin) {
    return (
      <Modal title="Changer mon mot de passe" sub="Administrateur — sans mot de passe actuel ni code e-mail." width={440}
        footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button><button className="btn gold" disabled={busy} onClick={() => void validerAncien()}>Enregistrer</button></>}>
        <ChampMdp label="Nouveau mot de passe" value={pw} onChange={setPw} />
        <ChampMdp label="Confirmer" value={pw2} onChange={setPw2} onEnter={() => void validerAncien()} />
        {err && <div className="alert-box danger" style={{ marginTop: 12 }}>{err}</div>}
      </Modal>
    );
  }

  const enCours = mesDemandes.find((d) => d.statut === "en_attente_rh" || d.statut === "transmis_admin");
  const footer = onglet === "ancien"
    ? <button className="btn gold" disabled={busy} onClick={() => void validerAncien()}>Enregistrer</button>
    : onglet === "code"
      ? (codeEnvoye
        ? <button className="btn gold" disabled={busy} onClick={() => void validerCode()}>Valider le code et enregistrer</button>
        : <button className="btn gold" disabled={busy} onClick={() => void envoyerCode()}>Envoyer le code</button>)
      : <button className="btn gold" disabled={busy} onClick={() => void contacterRH()}>{enCours ? "Écrire aux RH" : "Envoyer la demande et écrire aux RH"}</button>;

  return (
    <Modal title="Changer mon mot de passe" sub="Au moins 6 caractères." width={480}
      footer={<><button className="btn ghost" onClick={closeModal}>Annuler</button>{footer}</>}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" className={`btn sm ${onglet === "ancien" ? "gold" : "ghost"}`} onClick={() => changerOnglet("ancien")}>Mot de passe actuel</button>
        <button type="button" className={`btn sm ${onglet === "code" ? "gold" : "ghost"}`} onClick={() => changerOnglet("code")}>Code par e-mail</button>
        <button type="button" className={`btn sm ${onglet === "rh" ? "gold" : "ghost"}`} onClick={() => changerOnglet("rh")}>Contacter les RH</button>
      </div>

      {onglet === "ancien" ? (
        <>
          <ChampMdp label="Mot de passe actuel" value={ancien} onChange={setAncien} auto="current-password" />
          <ChampMdp label="Nouveau mot de passe" value={pw} onChange={setPw} />
          <ChampMdp label="Confirmer" value={pw2} onChange={setPw2} onEnter={() => void validerAncien()} />
        </>
      ) : null}

      {onglet === "code" ? (
        <>
          <p className="rowsub" style={{ marginTop: 12 }}>
            Un code est envoyé à <b>{email}</b>. Saisissez-le ci-dessous avec votre nouveau mot de passe.
            Si l'e-mail contient un lien, cliquez dessus : l'application vous demandera directement le nouveau mot de passe.
          </p>
          {codeEnvoye ? (
            <>
              <div className="field" style={{ marginTop: 10 }}>
                <label className="field-label">Code reçu par e-mail</label>
                <input className="field-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
              </div>
              <ChampMdp label="Nouveau mot de passe" value={pw} onChange={setPw} />
              <ChampMdp label="Confirmer" value={pw2} onChange={setPw2} onEnter={() => void validerCode()} />
              <button type="button" className="btn ghost sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => void envoyerCode()}>Renvoyer le code</button>
            </>
          ) : null}
        </>
      ) : null}

      {onglet === "rh" ? (
        <>
          <p className="rowsub" style={{ marginTop: 12 }}>
            Les RH vérifient votre identité puis transmettent la demande à l'administrateur, qui définit un nouveau mot de passe.
            Vous pourrez ensuite le changer avec l'option « Mot de passe actuel ».
          </p>
          {enCours ? (
            <div className="alert-box" style={{ marginTop: 10 }}>Demande du {new Date(enCours.created_at).toLocaleDateString("fr-FR")} : {STATUT_DEMANDE[enCours.statut]}.</div>
          ) : (
            <div className="field" style={{ marginTop: 10 }}>
              <label className="field-label">Message aux RH (facultatif)</label>
              <textarea className="field-input" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ex. : je n'ai plus accès à mon e-mail." />
            </div>
          )}
          {mesDemandes.filter((d) => d !== enCours).slice(0, 3).map((d) => (
            <div key={d.id} className="rowsub" style={{ marginTop: 6 }}>
              {new Date(d.created_at).toLocaleDateString("fr-FR")} — {STATUT_DEMANDE[d.statut] || d.statut}{d.rh_motif ? ` (${d.rh_motif})` : ""}
            </div>
          ))}
        </>
      ) : null}

      {err && <div className="alert-box danger" style={{ marginTop: 12 }}>{err}</div>}
    </Modal>
  );
}

/** Opened when the app is reached through the password-reset email link. Cannot be dismissed. */
export function NouveauMotDePasseApresLienModal() {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const valider = async () => {
    setErr(""); setBusy(true);
    const e = await definirMotDePasseApresLien(pw, pw2);
    setBusy(false);
    if (e) { setErr(e); return; }
    closeModal();
    toast("Mot de passe mis à jour ✓", "success");
  };
  return (
    <Modal title="Définir un nouveau mot de passe" sub="Votre adresse e-mail a été vérifiée. Choisissez votre nouveau mot de passe." width={440}
      onClose={() => toast("Choisissez d'abord votre nouveau mot de passe.")}
      footer={<button className="btn gold" disabled={busy} onClick={() => void valider()}>Enregistrer</button>}>
      <ChampMdp label="Nouveau mot de passe" value={pw} onChange={setPw} />
      <ChampMdp label="Confirmer" value={pw2} onChange={setPw2} onEnter={() => void valider()} />
      {err && <div className="alert-box danger" style={{ marginTop: 12 }}>{err}</div>}
    </Modal>
  );
}

/** Login page: forgotten password by emailed code. */
export function MotDePasseOublie({ emailInitial, onRetour }: { emailInitial: string; onRetour: () => void }) {
  const [email, setEmail] = useState(emailInitial);
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [envoye, setEnvoye] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const envoyer = async () => {
    setErr(""); setInfo(""); setBusy(true);
    const e = await envoyerCodeMotDePasse(email);
    setBusy(false);
    if (e) { setErr(e); return; }
    setEnvoye(true);
    setInfo(`Si un compte existe pour ${email.trim().toLowerCase()}, un e-mail vient d'être envoyé. Saisissez le code, ou cliquez sur le lien de l'e-mail.`);
  };
  const valider = async () => {
    setErr(""); setBusy(true);
    const e = await changerMotDePasseAvecCode(email, code, pw, pw2);
    if (e) { setBusy(false); setErr(e); return; }
    await restoreSession();
    setBusy(false);
    toast("Mot de passe mis à jour ✓", "success");
  };

  return (
    <div className="login-form">
      {err ? <div className="err">{err}</div> : null}
      {info ? <div className="rowsub" style={{ marginBottom: 6 }}>{info}</div> : null}
      <label htmlFor="reset-email">Adresse email</label>
      <div className="login-input">
        <input id="reset-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="prenom.nom@dcenergy.gn" disabled={envoye} />
      </div>
      {envoye ? (
        <>
          <label htmlFor="reset-code">Code reçu par e-mail</label>
          <div className="login-input"><input id="reset-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></div>
          <label htmlFor="reset-pw">Nouveau mot de passe</label>
          <div className="login-input"><input id="reset-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <label htmlFor="reset-pw2">Confirmer</label>
          <div className="login-input"><input id="reset-pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void valider(); }} /></div>
          <button type="button" className="btn gold big" disabled={busy} onClick={() => void valider()}>{busy ? "Vérification…" : "Valider et se connecter"}</button>
          <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void envoyer()}>Renvoyer le code</button>
        </>
      ) : (
        <button type="button" className="btn gold big" disabled={busy} onClick={() => void envoyer()}>{busy ? "Envoi…" : "Recevoir un code par e-mail"}</button>
      )}
      <p className="rowsub" style={{ marginTop: 6 }}>Plus d'accès à votre e-mail ? Contactez les RH : après vérification de votre identité, l'administrateur définira un nouveau mot de passe.</p>
      <button type="button" className="btn ghost sm" onClick={onRetour}>← Retour à la connexion</button>
    </div>
  );
}
