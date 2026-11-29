import { useState, type ReactNode } from "react";

const STORAGE_PREFIX = "astroplan-collapse:";

export function readCollapseState(storageKey: string | undefined, defaultOpen: boolean): boolean {
  if (!storageKey) return defaultOpen;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
    if (raw === "1") return true;
    if (raw === "0") return false;
  } catch {
    // Stockage local indisponible (mode privé strict, SSR, tests)
  }
  return defaultOpen;
}

export function writeCollapseState(storageKey: string | undefined, open: boolean): void {
  if (!storageKey) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, open ? "1" : "0");
  } catch {
    // Ignorer si quota ou stockage indisponible
  }
}

export interface CollapsibleSectionProps {
  title: string;
  summary?: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  storageKey?: string;
  nested?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Bloc repliable réutilisable (carte ou sous-bloc imbriqué) avec mémorisation de l'état
 * dans localStorage et résumé compact visible lorsque le bloc est replié.
 */
export function CollapsibleSection({
  title,
  summary,
  actions,
  defaultOpen = true,
  storageKey,
  nested = false,
  className = "",
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState<boolean>(() => readCollapseState(storageKey, defaultOpen));

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      writeCollapseState(storageKey, next);
      return next;
    });
  };

  const containerClass = nested
    ? `collapsible collapsible-nested ${className}`.trim()
    : `card col collapsible ${className}`.trim();

  return (
    <section className={containerClass} data-open={open ? "true" : "false"}>
      <div className="collapsible-header">
        <button
          type="button"
          className="collapsible-toggle"
          aria-expanded={open}
          onClick={toggle}
        >
          <span className="collapsible-chevron" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
          <span className={nested ? "collapsible-title-nested" : "card-title"}>{title}</span>
          {summary && <span className="collapsible-summary">{summary}</span>}
        </button>
        {actions && <div className="row collapsible-actions">{actions}</div>}
      </div>

      {open && <div className="col collapsible-body">{children}</div>}
    </section>
  );
}
