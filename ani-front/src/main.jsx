import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./AuthContext";
import { LangProvider } from "./i18n/LangContext";
import { AuthModalProvider } from "./AuthModalContext";
import App from "./App.jsx";
import "./index.css";
import "./styles/extra.css";
import "./styles/responsive.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <LangProvider>
        <AuthProvider>
          <AuthModalProvider>
            <App />
          </AuthModalProvider>
        </AuthProvider>
      </LangProvider>
    </BrowserRouter>
  </StrictMode>
);
