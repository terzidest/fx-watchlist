import { useEffect } from "react";
import { LoginScreen } from "./components/LoginScreen";
import { Watchlist } from "./components/Watchlist";
import { useAuthStore } from "./store/authStore";

export function App() {
  const status = useAuthStore((state) => state.status);
  const checkSession = useAuthStore((state) => state.checkSession);

  // Restore an existing session on page load.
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
