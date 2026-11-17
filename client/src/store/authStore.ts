/* Tracks sign-in state and notices for the client. */

import { create } from "zustand";
import { api } from "../lib/api";

type AuthStatus =
  | "checking" // asking the server whether a session exists (page load)
  | "signedOut"
  | "signedIn";

interface AuthState {
  status: AuthStatus;
  username: string | null;
  /* Explains on the login screen why the session ended or could not be checked. */
  notice: string | null;
  /* Shown next to the log out button if logging out failed. */
  logoutError: string | null;

  checkSession(): Promise<void>;
  /* Returns null on success, or the message to show on failure. */
  login(username: string, password: string): Promise<string | null>;
  logout(): Promise<void>;
  sessionEnded(): void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "checking",
  username: null,
  notice: null,
  logoutError: null,

  checkSession: async () => {
    const result = await api.getSession();
    // A late startup response must not overwrite newer auth state.
    if (get().status !== "checking") return;

    if (result.ok) {
      set({ status: "signedIn", username: result.data.username, notice: null });
    } else {
      // A 401 is expected when there is no session.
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
      // Only clear local auth state after the server confirms logout.
      set({ logoutError: "Could not log out. Try again." });
      return;
    }
    set({ status: "signedOut", username: null, notice: null, logoutError: null });
  },

  sessionEnded: () => {
    if (get().status !== "signedIn") return;
    set({ status: "signedOut", username: null, notice: "Your session has ended. Sign in again to continue." });
  },
}));
