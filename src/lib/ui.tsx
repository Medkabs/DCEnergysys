/*
 * Imperative UI primitives usable from any action function (not only components):
 *   toast(msg)                       — transient notification
 *   openModal(<Comp/>) / closeModal()— modal stack
 *   confirmerSuppression(t, d, fn)  — standard "delete permanently?" dialog
 *   confirmDialog({...})            — Promise<boolean>
 *   promptDialog({...})             — Promise<string | null>
 */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

/* ---------------------------------------------------------------------- */
/* Tiny external store helper                                              */
/* ---------------------------------------------------------------------- */
function createStore<T>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (next: T) => { state = next; listeners.forEach((l) => l()); },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}

/* ---------------------------------------------------------------------- */
/* TOASTS                                                                   */
/* ---------------------------------------------------------------------- */
type ToastKind = "info" | "success" | "error" | "warning";
interface ToastItem { id: number; msg: string; kind: ToastKind }
const toastStore = createStore<ToastItem[]>([]);
let toastSeq = 0;

function guessKind(msg: string): ToastKind {
  if (/^⚠|impossible|échec|erreur/i.test(msg)) return "error";
  if (/✓|enregistr|valid|créé|cree|supprim|envoy|transmis|signé|mis à jour|réussi/i.test(msg)) return "success";
  return "info";
}

export function toast(msg: string, kind?: ToastKind) {
  const id = ++toastSeq;
  toastStore.set([...toastStore.get(), { id, msg, kind: kind || guessKind(msg) }]);
  setTimeout(() => toastStore.set(toastStore.get().filter((t) => t.id !== id)), 7000);
}

export function ToastHost() {
  const items = useSyncExternalStore(toastStore.subscribe, toastStore.get);
  return (
    <div className="toast-wrap">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span className="toast-ic">
            {t.kind === "success" ? <CheckCircle2 size={17} /> : t.kind === "error" ? <XCircle size={17} /> : t.kind === "warning" ? <AlertTriangle size={17} /> : <Info size={17} />}
          </span>
          <span className="toast-msg">{t.msg}</span>
          <button className="toast-x" onClick={() => toastStore.set(toastStore.get().filter((x) => x.id !== t.id))} aria-label="Fermer"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* MODALS                                                                   */
/* ---------------------------------------------------------------------- */
interface ModalEntry { id: number; node: ReactNode; dismissable: boolean }
const modalStore = createStore<ModalEntry[]>([]);
let modalSeq = 0;

/** Opens a modal. `node` is usually a component that renders <Modal>…</Modal>. */
export function openModal(node: ReactNode, opts?: { dismissable?: boolean }) {
  modalStore.set([...modalStore.get(), { id: ++modalSeq, node, dismissable: opts?.dismissable !== false }]);
}
/** Closes the top-most modal. */
export function closeModal() {
  modalStore.set(modalStore.get().slice(0, -1));
}
export function closeAllModals() {
  modalStore.set([]);
}
export function isModalOpen(): boolean {
  return modalStore.get().length > 0;
}

export function ModalHost() {
  const stack = useSyncExternalStore(modalStore.subscribe, modalStore.get);
  useEffect(() => {
    if (!stack.length) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && stack[stack.length - 1]?.dismissable) closeModal(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stack]);
  return (
    <>
      {stack.map((m, i) => (
        <div
          key={m.id}
          className="modal-overlay"
          style={{ zIndex: 50 + i }}
          onMouseDown={(e) => { if (e.target === e.currentTarget && m.dismissable && i === stack.length - 1) closeModal(); }}
        >
          {m.node}
        </div>
      ))}
    </>
  );
}

/** Standard modal frame. */
export function Modal(props: {
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
  onClose?: () => void;
}) {
  return (
    <div className="modal" style={props.width ? { maxWidth: props.width } : undefined} role="dialog" aria-modal="true">
      <div className="modal-header">
        <div>
          <h3>{props.title}</h3>
          {props.sub ? <div className="sub">{props.sub}</div> : null}
        </div>
        <button className="modal-close" onClick={props.onClose || closeModal} aria-label="Fermer"><X size={18} /></button>
      </div>
      <div className="modal-body">{props.children}</div>
      {props.footer ? <div className="modal-actions">{props.footer}</div> : null}
    </div>
  );
}

/* ---------------------------------------------------------------------- */
/* CONFIRM / PROMPT                                                         */
/* ---------------------------------------------------------------------- */
function ConfirmBox(props: {
  title: ReactNode; message?: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean;
  onResult: (ok: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={props.title}
      onClose={() => { closeModal(); props.onResult(false); }}
      footer={
        <>
          <button className="btn ghost" onClick={() => { closeModal(); props.onResult(false); }}>{props.cancelLabel || "Annuler"}</button>
          <button
            className={`btn ${props.danger ? "danger-solid" : "gold"}`}
            disabled={busy}
            onClick={() => { setBusy(true); closeModal(); props.onResult(true); }}
          >
            {props.confirmLabel || "Confirmer"}
          </button>
        </>
      }
    >
      {props.message ? <div className="rowsub" style={{ fontSize: 13, lineHeight: 1.55 }}>{props.message}</div> : null}
    </Modal>
  );
}

export function confirmDialog(opts: { title: ReactNode; message?: ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => openModal(<ConfirmBox {...opts} onResult={resolve} />));
}

/** Same behaviour as the original: confirm, then run onConfirm. */
export function confirmerSuppression(titre: ReactNode, description: ReactNode, onConfirm: () => any) {
  openModal(
    <ConfirmBox
      title={titre}
      danger
      confirmLabel="Oui, supprimer définitivement"
      message={<>{description} Cette action est <b>irréversible</b>.</>}
      onResult={(ok) => { if (ok) onConfirm(); }}
    />,
  );
}

function PromptBox(props: {
  title: ReactNode; label?: ReactNode; placeholder?: string; defaultValue?: string; multiline?: boolean;
  required?: boolean; confirmLabel?: string; danger?: boolean; onResult: (v: string | null) => void;
}) {
  const [v, setV] = useState(props.defaultValue || "");
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const submit = () => {
    if (props.required && !v.trim()) { toast("Ce champ est obligatoire."); return; }
    closeModal();
    props.onResult(v);
  };
  return (
    <Modal
      title={props.title}
      onClose={() => { closeModal(); props.onResult(null); }}
      footer={
        <>
          <button className="btn ghost" onClick={() => { closeModal(); props.onResult(null); }}>Annuler</button>
          <button className={`btn ${props.danger ? "danger-solid" : "gold"}`} onClick={submit}>{props.confirmLabel || "Valider"}</button>
        </>
      }
    >
      {props.label ? <label className="field-label">{props.label}</label> : null}
      {props.multiline ? (
        <textarea ref={ref} className="field-input" rows={4} placeholder={props.placeholder} value={v} onChange={(e) => setV(e.target.value)} />
      ) : (
        <input ref={ref} className="field-input" placeholder={props.placeholder} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
      )}
    </Modal>
  );
}

export function promptDialog(opts: {
  title: ReactNode; label?: ReactNode; placeholder?: string; defaultValue?: string; multiline?: boolean;
  required?: boolean; confirmLabel?: string; danger?: boolean;
}): Promise<string | null> {
  return new Promise((resolve) => openModal(<PromptBox {...opts} onResult={resolve} />));
}

/** Red banner-style error dialog (original: openErrorBanner). */
export function openErrorBanner(message: ReactNode) {
  openModal(
    <Modal title="Opération impossible" footer={<button className="btn gold" onClick={closeModal}>Compris</button>}>
      <div className="alert-box danger">{message}</div>
    </Modal>,
  );
}
