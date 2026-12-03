import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { setUnauthorizedHandler } from "../../shared/api/httpClient";
import { connectRealtime, disconnectRealtime } from "../../shared/ws/stompClient";
import {
  loginUser,
  logoutUser,
  refreshSession,
  registerUser,
  type AuthUser,
} from "./authApi";

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      disconnectRealtime();
      setUser(null);
    });
    refreshSession()
      .then((res) => {
        setUser(res.user);
        connectRealtime();
      })
      .catch(() => setUser(null))
      .finally(() => setIsLoading(false));

    return () => {
      setUnauthorizedHandler(null);
      disconnectRealtime();
    };
  }, []);

  const login = useCallback(async (email: string, password: string, rememberMe: boolean) => {
    const res = await loginUser({ email, password, rememberMe });
    setUser(res.user);
    connectRealtime();
  }, []);

  const register = useCallback(async (email: string, password: string, displayName: string) => {
    const res = await registerUser({ email, password, displayName });
    setUser(res.user);
    connectRealtime();
  }, []);

  const logout = useCallback(async () => {
    disconnectRealtime();
    await logoutUser();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
