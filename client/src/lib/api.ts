/**
 * The HTTP calls the client makes: login, logout and "am I signed in".
 *
 * Every call returns a result object instead of throwing, so callers have to
 * deal with failure and can tell its kinds apart: the server said no (with a
 * status and a message), or the server could not be reached at all (status null).
 */

import type { SessionResponse } from "@fx/shared";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number | null; message: string };

const UNREACHABLE = "The server cannot be reached. Check that it is running and try again.";

async function request<T>(path: string, init: RequestInit, readBody: boolean): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (err) {
    // fetch only throws when no answer arrived: network down, server stopped.
    console.error(`[api] ${init.method ?? "GET"} ${path} did not reach the server:`, err);
    return { ok: false, status: null, message: UNREACHABLE };
  }

  if (response.ok) {
    try {
      return { ok: true, data: (readBody ? await response.json() : undefined) as T };
    } catch (err) {
      console.error(`[api] ${path} answered ${response.status} with a body that is not JSON:`, err);
      return { ok: false, status: response.status, message: "The server sent an unexpected response." };
    }
  }

  // Errors from our server carry { error, message }. Anything else (a proxy
  // error page, for example) gets a generic message with the status in it.
  let message = `The server answered with an error (${response.status}).`;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && typeof (body as { message?: unknown }).message === "string") {
      message = (body as { message: string }).message;
    }
  } catch {
    // Not JSON: keep the generic message.
  }
  // The dev proxy answers 500/502 when the Express server is down.
  if (response.status >= 500) message = UNREACHABLE;
  return { ok: false, status: response.status, message };
}

/** A 200 whose body does not look like a session is treated as a failure, not trusted. */
function checkSession(result: ApiResult<SessionResponse>): ApiResult<SessionResponse> {
  if (result.ok && typeof result.data?.username !== "string") {
    return { ok: false, status: 200, message: "The server sent an unexpected response." };
  }
  return result;
}

export const api = {
  async getSession(): Promise<ApiResult<SessionResponse>> {
    return checkSession(await request<SessionResponse>("/api/session", {}, true));
  },

  async login(username: string, password: string): Promise<ApiResult<SessionResponse>> {
    return checkSession(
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
