import { afterEach, describe, expect, it, vi } from "vitest";
import { getAccessToken, setAccessToken } from "../../shared/api/httpClient";
import { loginUser } from "./authApi";

describe("authApi", () => {
  afterEach(() => {
    setAccessToken(null);
    vi.restoreAllMocks();
  });

  it("sends rememberMe flag to /api/auth/login and stores access token", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toEqual({
        email: "alice@example.com",
        password: "password123",
        rememberMe: true,
      });
      return new Response(
        JSON.stringify({
          accessToken: "token-123",
          user: { id: "u1", email: "alice@example.com", displayName: "Alice", role: "USER" },
        }),
        { status: 200 },
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    const res = await loginUser({
      email: "alice@example.com",
      password: "password123",
      rememberMe: true,
    });

    expect(res.user.email).toBe("alice@example.com");
    expect(getAccessToken()).toBe("token-123");
  });
});
