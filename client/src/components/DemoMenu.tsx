/**
 * Reviewer controls. Not a product feature: they call the server's debug
 * endpoints to cause the failures the interface has to handle.
 */

import { DropdownMenu } from "radix-ui";
import { useState } from "react";

interface DemoAction {
  label: string;
  hint: string;
  path: string;
}

const ACTIONS: DemoAction[] = [
  { label: "Drop connection", hint: "Reconnects right away", path: "/api/debug/drop-connections" },
  { label: "10-second outage", hint: "Reconnecting, then restored", path: "/api/debug/drop-connections?seconds=10" },
  { label: "30-second outage", hint: "Long enough to become unavailable", path: "/api/debug/drop-connections?seconds=30" },
  { label: "Trigger server error", hint: "Server sends an error message", path: "/api/debug/server-error" },
];

export function DemoMenu() {
  // A failed demo request is shown next to the button instead of being swallowed.
  const [error, setError] = useState<string | null>(null);

  const run = async (action: DemoAction): Promise<void> => {
    setError(null);
    try {
      const response = await fetch(action.path, { method: "POST" });
      if (!response.ok) throw new Error(`server answered ${response.status}`);
    } catch (err) {
      console.error(`[demo] "${action.label}" failed:`, err);
      setError(`"${action.label}" failed: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  };

  return (
    <div className="flex items-center gap-3">
      {error && (
        <span role="alert" className="text-xs text-rose-300">
          ⚠ {error}
        </span>
      )}

      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="rounded border border-dashed border-slate-600 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
          Demo controls ▾
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-50 w-72 rounded border border-slate-700 bg-slate-900 p-1 text-sm text-slate-100 shadow-xl"
          >
            <DropdownMenu.Label className="px-3 py-1.5 text-xs text-slate-400">
              For reviewers: simulate failures
            </DropdownMenu.Label>
            {ACTIONS.map((action) => (
              <DropdownMenu.Item
                key={action.path}
                onSelect={() => void run(action)}
                className="cursor-pointer rounded px-3 py-1.5 outline-none data-[highlighted]:bg-slate-800"
              >
                <div>{action.label}</div>
                <div className="text-xs text-slate-400">{action.hint}</div>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
