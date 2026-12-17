import { useState } from "react";
import { Eye, EyeOff, History, KeyRound, Lock, Mail, Moon, ShieldCheck, Sun, UsersRound } from "lucide-react";
import { login } from "@/store/session";
import { publicAssetUrl } from "@/lib/config";
import { MotDePasseOublie } from "./MotDePasse";
import { toggleTheme, useTheme } from "./theme";

const GARANTIES = [
  { ic: ShieldCheck, t: "Connexion chiffrée" },
  { ic: UsersRound, t: "Accès par rôle" },
  { ic: History, t: "Actions tracées" },
];

export function Login({ onRevoirIntro }: { onRevoirIntro?: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [oubli, setOubli] = useState(false);
  const theme = useTheme();

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErr("");
    setBusy(true);
    const msg = await login(email, password);
    setBusy(false);
    if (msg) setErr(msg);
  };

  return (
    <div className="auth-stage auth-login">
      <div className="auth-glow" aria-hidden="true" />
      <div className="auth-grain" aria-hidden="true" />
      <button
        type="button"
        className="auth-theme"
        title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
        aria-label={theme === "dark" ? "Mode clair" : "Mode sombre"}
        onClick={() => toggleTheme()}
      >
        {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <main className="auth-card">
        <span className="auth-rim l" aria-hidden="true" />
        <span className="auth-rim r" aria-hidden="true" />
        <img className="auth-logo" src={publicAssetUrl("dc-energy-logo-clear.png")} alt="DC Energy" />
        <h1 className={oubli ? "long" : undefined}>{oubli ? "Mot de passe oublié" : "Connexion"}</h1>
        <p className="auth-sub">
          {oubli
            ? "Recevez un code par e-mail pour choisir un nouveau mot de passe."
            : "Retrouvez vos commandes, votre stock, vos paiements et vos validations là où vous les avez laissés."}
        </p>

        {oubli ? <MotDePasseOublie emailInitial={email} onRetour={() => setOubli(false)} /> : (
          <form className="login-form" onSubmit={submit}>
            {err ? <div className="err">{err}</div> : null}
            <label htmlFor="login-email" className="auth-sr">Adresse email</label>
            <div className="login-input">
              <Mail size={16} className="li-ic" />
              <input id="login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Adresse e-mail professionnelle" />
            </div>
            <label htmlFor="login-password" className="auth-sr">Mot de passe</label>
            <div className="login-input">
              <Lock size={16} className="li-ic" />
              <input id="login-password" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe" />
              <button type="button" className="eye" onClick={() => setShow(!show)} aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
            </div>
            <button className="btn gold big auth-submit" disabled={busy} type="submit">{busy ? "Connexion…" : "Se connecter"}</button>
            <div className="auth-badges">
              {GARANTIES.map((g) => <span key={g.t}><g.ic size={13} />{g.t}</span>)}
            </div>
            <p className="auth-foot">
              Mot de passe perdu ?{" "}
              <button type="button" className="auth-link" onClick={() => { setErr(""); setOubli(true); }}><KeyRound size={12} />Réinitialiser</button>
            </p>
          </form>
        )}
      </main>

      <footer className="auth-footer">
        <span>DC Energy SARL · Sans-Fil, Kaloum · Conakry</span>
        {onRevoirIntro ? <button type="button" className="auth-link" onClick={onRevoirIntro}>Revoir l'introduction</button> : null}
      </footer>
    </div>
  );
}
