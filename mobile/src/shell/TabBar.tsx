import type { TabId } from "./logic";

const TABS: ReadonlyArray<readonly [TabId, string]> = [
  ["tonight", "Ce soir"],
  ["targets", "Cibles"],
  ["settings", "Réglages"],
];

export function TabBar(props: { tab: TabId; onChange: (tab: TabId) => void }) {
  return (
    <nav className="m-tabbar" aria-label="Onglets">
      {TABS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-current={props.tab === id ? "page" : undefined}
          onClick={() => props.onChange(id)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
