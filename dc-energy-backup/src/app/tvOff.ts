import { logout } from "@/store/session";

const DUREE_EXTINCTION = 1150;
const DUREE_RALLUMAGE = 900;
let enCours = false;

const attendre = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Sign-out with an old-TV switch-off: the screen collapses to a line, then a dot, then the login powers on. */
export async function eteindreEtDeconnecter(): Promise<void> {
  if (enCours) return;
  enCours = true;
  const html = document.documentElement;
  try {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      await logout();
      return;
    }
    const haut = window.scrollY - (document.getElementById("root")?.offsetTop ?? 0);
    const bas = haut + window.innerHeight;
    html.style.setProperty("--tv-y", `${haut + window.innerHeight / 2}px`);
    html.style.setProperty("--tv-clip", `polygon(0 ${haut}px, 100% ${haut}px, 100% ${bas}px, 0 ${bas}px)`);
    html.classList.add("tv-off");
    await attendre(DUREE_EXTINCTION);
    await logout();
    window.scrollTo(0, 0);
    html.classList.remove("tv-off");
    html.classList.add("tv-on");
    await attendre(DUREE_RALLUMAGE);
  } finally {
    html.classList.remove("tv-off", "tv-on");
    enCours = false;
  }
}
