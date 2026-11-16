/**
 * Who is signed in.
 *
 * The session itself lives in an HttpOnly cookie that this code cannot read,
 * and the password is never kept anywhere. All the client knows is the answer
 * the server gave: signed in (and as whom) or not.
 */

import { create } from "zustand";
import { api } from "../lib/api";

export type AuthStatus =
  | "checking" // asking the server whether a session exists (page load)
  | "signedOut"
  | "signedIn";

interface AuthState {
  status: AuthStatus;
  username: string | null;
  /** Shown on the login screen: why the user ended up there, if not by choice. */
  notice: string | null;
  /** Shown next to the log out button if logging out failed. */
  logoutError: string | null;

  checkSession(): Promise<void>;
  /** Returns null on success, or the message to show on failure. */
  login(username: string, password: string): Promise<string | null>;
  logout(): Promise<void>;
  /** The server ended the session (expired, or logged out elsewhere). */
  sessionEnded(): void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "checking",
  username: null,
  notice: null,
  logoutError: null,

  checkSession: async () => {
    const result = await api.getSession();
    if (result.ok) {
      set({ status: "signedIn", username: result.data.username, notice: null });
    } else {
      // 401 is the ordinary "not signed in". Anything else is a problem worth showing.
      set({ status: "signedOut", username: null, notice: result.status === 401 ? null : result.message });
    }
  },

  login: async (username, password) => {
    const result = await api.login(username, password);
    if (!result.ok) return result.message;
    set({ status: "signedIn", username: result.data.username, notice: null, logoutError: null });
    return null;
  },

  logout: async () => {
    const result = await api.logout();
    if (!result.ok) {
      // The session still exists on the server, so pretending to be signed out
      // would be untrue: a refresh would sign the user straight back in.
      set({ logoutError: "Could not log out. Try again." });
      return;
    }
    set({ status: "signedOut", username: null, notice: null, logoutError: null });
  },

  sessionEnded: () => {
    if (get().status !== "signedIn") return; // already handled, e.g. by our own logout
    set({ status: "signedOut", username: null, notice: "Your session has ended. Sign in again to continue." });
  },
}));
