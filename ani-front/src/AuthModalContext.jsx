import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

// Вікно входу / реєстрації відкривається поверх поточної сторінки
const AuthModalContext = createContext({ mode: null, open: () => {}, close: () => {} });

export function AuthModalProvider({ children }) {
  const [mode, setMode] = useState(null); // null | "login" | "register" | "confirm" | "privacy"
  const open = useCallback((m = "login") => setMode(m), []);
  const close = useCallback(() => setMode(null), []);
  const value = useMemo(() => ({ mode, setMode, open, close }), [mode, open, close]);
  return <AuthModalContext.Provider value={value}>{children}</AuthModalContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuthModal = () => useContext(AuthModalContext);

// Для старих адрес /login, /register, /confirm: відкриваємо вікно й повертаємося на головну
export function AuthRedirect({ mode }) {
  const { open } = useAuthModal();
  const navigate = useNavigate();
  useEffect(() => { open(mode); navigate("/", { replace: true }); }, [mode, open, navigate]);
  return null;
}
