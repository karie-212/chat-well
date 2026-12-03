import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, getAccessToken, setAccessToken } from "./httpClient";

describe("httpClient", () => {
  afterEach(() => {
    setAccessToken(null);
    vi.restoreAllMocks();
  });

  it("attaches bearer token and deduplicates concurrent refresh on 401", async () => {
    setAccessToken("expired-token");

    let refreshCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);

      if (url === "/api/auth/refresh") {
        refreshCount += 1;
        return new Response(JSON.stringify({ accessToken: "fresh-token" }), { status: 200 });
      }

      if (headers.get("Authorization") === "Bearer expired-token") {
        return new Response(JSON.stringify({ status: 401, detail: "Expired" }), { status: 401 });
      }

      expect(headers.get("Authorization")).toBe("Bearer fresh-token");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const [a, b] = await Promise.all([
      apiFetch<{ ok: boolean }>("/api/protected-1"),
      apiFetch<{ ok: boolean }>("/api/protected-2"),
    ]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(refreshCount).toBe(1);
    expect(getAccessToken()).toBe("fresh-token");
  });
});
