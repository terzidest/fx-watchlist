/**
 * Favourites in browser storage.
 *
 * localStorage can be missing (some private modes), full, or contain anything
 * at all (an older version of the app, a manual edit). Nothing read from it is
 * trusted, and no failure here is allowed to break the application.
 */

const STORAGE_KEY = "fx-watchlist:favourites:v1";
const MAX_FAVOURITES = 500; // far above the 100 pairs; only guards against absurd stored data

/** Returns the stored favourites, or an empty set if there are none or they are unusable. */
export function loadFavourites(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return new Set(); // nothing stored yet: the normal first visit

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("stored value is not a list");

    // Keep what is usable (strings), drop the rest.
    const symbols = parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
    return new Set(symbols.slice(0, MAX_FAVOURITES));
  } catch (err) {
    console.warn("[favourites] stored favourites could not be read, starting with none:", err);
    return new Set();
  }
}

/** Stores the favourites. Returns false if the browser refused, so the caller can tell the user. */
export function saveFavourites(favourites: ReadonlySet<string>): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...favourites]));
    return true;
  } catch (err) {
    console.warn("[favourites] could not be saved:", err);
    return false;
  }
}
