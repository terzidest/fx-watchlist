const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/* Formats epoch milliseconds as local time, including seconds. */
export const formatTime = (ts: number): string => timeFormat.format(ts);

/* Keeps only ASCII letters and uppercases them, so "eur/usd" becomes "EURUSD". */
export const normaliseSymbol = (text: string): string => text.replace(/[^a-z]/gi, "").toUpperCase();
