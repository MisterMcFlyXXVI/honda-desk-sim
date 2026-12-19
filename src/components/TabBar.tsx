import { TABS, type TabId } from '../data/tabs';

export function TabBar({ active, onChange }: { active: TabId; onChange: (t: TabId) => void }) {
  return (
    <nav className="tabbar" role="tablist">
      {TABS.map((t) => (
        <button key={t} role="tab" aria-selected={t === active} className={t === active ? 'on' : ''} onClick={() => onChange(t)}>
          {t}
        </button>
      ))}
    </nav>
  );
}
