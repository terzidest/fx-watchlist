/**
 * Auth requests return an `ApiResult`. A failure has an HTTP status, or
 * `null` if fetch failed before returning a response.
 */

import type { SessionResponse } from "@fx/shared";

type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number | null; message: string };

const UNREACHABLE = "The server cannot be reached. Check that it is running and try again.";
const UNEXPECTED_RESPONSE = "The server sent an unexpected response.";

async function request<T>(path: string, init: RequestInit, readBody: boolean): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (err) {
    console.error(`[api] ${init.method ?? "GET"} ${path} did not reach the server:`, err);
    return { ok: false, status: null, message: UNREACHABLE };
  }

  if (response.ok) {
    try {
      return { ok: true, data: (readBody ? await response.json() : undefined) as T };
    } catch (err) {
      console.error(`[api] ${path} answered ${response.status} with a body that is not JSON:`, err);
      return { ok: false, status: response.status, message: UNEXPECTED_RESPONSE };
    }
  }

  // Vite returns a plain-text 502 when it cannot reach the API.
  let message = response.status === 502
    ? UNREACHABLE
    : `The server answered with an error (${response.status}).`;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && typeof (body as { message?: unknown }).message === "string") {
      message = (body as { message: string }).message;
    }
  } catch {}
  return { ok: false, status: response.status, message };
}

function validateSessionResponse(result: ApiResult<SessionResponse>): ApiResult<SessionResponse> {
  if (result.ok && typeof result.data?.username !== "string") {
    return { ok: false, status: 200, message: UNEXPECTED_RESPONSE };
  }
  return result;
}

export const api = {
  async getSession(): Promise<ApiResult<SessionResponse>> {
    return validateSessionResponse(await request<SessionResponse>("/api/session", {}, true));
  },

  async login(username: string, password: string): Promise<ApiResult<SessionResponse>> {
    return validateSessionResponse(
      await request<SessionResponse>(
        "/api/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
        },
        true,
      ),
    );
  },

  logout(): Promise<ApiResult<void>> {
    return request<void>("/api/logout", { method: "POST" }, false);
  },
};
