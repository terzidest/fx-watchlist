/**
 * The sign-in form.
 *
 * The password lives only in this component's state while the form is open.
 * It is sent once, over the login request, and is never stored.
 */

import { useState, type FormEvent } from "react";
import { useAuthStore } from "../store/authStore";

const inputClass =
  "w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 " +
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400";

export function LoginScreen() {
  const login = useAuthStore((state) => state.login);
  const notice = useAuthStore((state) => state.notice);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault(); // stop the browser's own form submission (a full page load)
    if (submitting) return; // a second click while the first request is still running

    setSubmitting(true);
    setError(null);
    const failure = await login(username, password);
    // On success the store switches to "signedIn" and this component is
    // removed, so there is nothing left to update here.
    if (failure) {
      setError(failure);
      setPassword(""); // a rejected password is not kept in the field
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="w-full max-w-sm rounded-lg border border-slate-800 bg-slate-900/40 p-6"
        noValidate
      >
        <h1 className="text-lg font-semibold">FX Watchlist</h1>
        <p className="mb-5 mt-1 text-sm text-slate-400">Sign in to see live prices.</p>

        {/* Why the user is here, when it was not their choice (session ended, server unreachable). */}
        {notice && !error && (
          <p role="status" className="mb-4 rounded border border-amber-700/60 bg-amber-950/40 px-3 py-2 text-sm text-amber-100">
            <span aria-hidden>ⓘ </span>
            {notice}
          </p>
        )}

        {/* role="alert" makes screen readers announce the failure as soon as it appears. */}
        {error && (
          <p role="alert" className="mb-4 rounded border border-rose-700/60 bg-rose-950/40 px-3 py-2 text-sm text-rose-100">
            <span aria-hidden>⚠ </span>
            {error}
          </p>
        )}

        <label htmlFor="username" className="mb-1 block text-sm font-medium">
          Username
        </label>
        <input
          id="username"
          name="username"
          type="text"
          autoComplete="username"
          autoFocus
          required
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          className={`${inputClass} mb-4`}
        />

        <label htmlFor="password" className="mb-1 block text-sm font-medium">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={`${inputClass} mb-5`}
        />

        <button
          type="submit"
          disabled={submitting || username === "" || password === ""}
          className="w-full rounded bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
        >
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
