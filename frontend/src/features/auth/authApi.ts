import { apiFetch, setAccessToken } from "../../shared/api/httpClient";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: string;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

export async function registerUser(payload: {
  email: string;
  password: string;
  displayName: string;
}): Promise<AuthResponse> {
  const res = await apiFetch<AuthResponse>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setAccessToken(res.accessToken);
  return res;
}

export async function loginUser(payload: {
  email: string;
  password: string;
  rememberMe: boolean;
}): Promise<AuthResponse> {
  const res = await apiFetch<AuthResponse>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setAccessToken(res.accessToken);
  return res;
}

export async function refreshSession(): Promise<AuthResponse> {
  const res = await apiFetch<AuthResponse>("/api/auth/refresh", {
    method: "POST",
  });
  setAccessToken(res.accessToken);
  return res;
}

export async function logoutUser(): Promise<void> {
  try {
    await apiFetch<void>("/api/auth/logout", { method: "POST" });
  } finally {
    setAccessToken(null);
  }
}

export function fetchMe(): Promise<AuthUser> {
  return apiFetch<AuthUser>("/api/auth/me");
}
