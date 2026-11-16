import { useEffect } from "react";
import { LoginScreen } from "./components/LoginScreen";
import { Watchlist } from "./components/Watchlist";
import { useAuthStore } from "./store/authStore";

/** Decides which screen to show: checking, login, or the watchlist. */
export function App() {
  const status = useAuthStore((state) => state.status);
  const checkSession = useAuthStore((state) => state.checkSession);

  // On page load, ask the server whether a session already exists, so a
  // refresh keeps the user signed in. The cookie cannot be read from here.
  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  if (status === "checking") {
    return (
      <div role="status" className="flex h-screen items-center justify-center gap-3 bg-slate-950 text-sm text-slate-300">
        <span
          aria-hidden
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
        />
        Checking your session…
      </div>
    );
  }

  return status === "signedIn" ? <Watchlist /> : <LoginScreen />;
}
