import { createContext, useContext, useEffect, useState } from "react";
import { api, getToken, setToken, clearToken } from "./api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  // При завантаженні сторінки перевіряємо збережений токен
  useEffect(() => {
    if (!getToken()) return;
    api
      .me()
      .then(setUser)
      .catch(() => clearToken())
      .finally(() => setLoading(false));
  }, []);

  const applyAuth = async (data) => {
    setToken(data.token);
    setUser(data.user);
    // повний профіль (аватар, статус, місто…)
    try { setUser(await api.me()); } catch { /* лишаємо дані з відповіді входу */ }
  };

  const login = async (emailOrUsername, password) => await applyAuth(await api.login(emailOrUsername, password));
  const register = async (username, email, password) => await applyAuth(await api.register(username, email, password));
  const logout = () => {
    clearToken();
    setUser(null);
  };

  return <AuthContext.Provider value={{ user, loading, login, register, logout, setUser }}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
