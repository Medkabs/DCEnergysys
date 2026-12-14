import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { initTheme } from "./app/theme";
import { AuthProvider } from "./contexts/AuthContext";
import "./index.css";
import "./styles/refonte.css";
import "./styles/auth.css";
import { installOrdresDG } from "./store/ordresDG";

initTheme();
installOrdresDG();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
