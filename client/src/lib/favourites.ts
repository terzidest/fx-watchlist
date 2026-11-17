/* Reads and writes favourites in browser storage. */

const STORAGE_KEY = "fx-watchlist:favourites:v1";
const MAX_FAVOURITES = 500; // Caps the number of entries restored from storage.

/* Falls back to an empty set when saved favourites are unavailable. */
export function loadFavourites(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return new Set();

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("stored value is not a list");

    const symbols = parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
    return new Set(symbols.slice(0, MAX_FAVOURITES));
  } catch (err) {
    console.warn("[favourites] stored favourites could not be read, starting with none:", err);
    return new Set();
  }
}

/* Returns false if the browser could not save the favourites. */
export function saveFavourites(favourites: ReadonlySet<string>): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...favourites]));
    return true;
  } catch (err) {
    console.warn("[favourites] could not be saved:", err);
    return false;
  }
}
