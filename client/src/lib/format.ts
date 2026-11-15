/** Formatting shared by the table and the status messages. */

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** Epoch milliseconds as a local wall-clock time, e.g. "14:02:11". */
export const formatTime = (ts: number): string => timeFormat.format(ts);

/**
 * Reduces a pair name or a search text to its letters, in upper case, so
 * "eur/usd", "EUR USD" and "eurusd" all become "EURUSD" and can be compared.
 */
export const normaliseSymbol = (text: string): string => text.replace(/[^a-z]/gi, "").toUpperCase();
