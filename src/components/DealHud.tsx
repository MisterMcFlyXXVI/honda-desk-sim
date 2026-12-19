import type { DealState } from '../game/useDeal';
import { StepPill } from './StepPill';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'warn' }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ?? ''}`}>{value}</span>
    </div>
  );
}

/** Middle bar: CSI %, Streak Multiplier, Commission Banked, Step Pill. */
export function DealHud({ deal }: { deal: DealState }) {
  return (
    <header className="hud" data-testid="deal-hud">
      <Stat label="CSI" value={`${deal.csi}%`} tone={deal.csi >= 90 ? 'good' : deal.csi < 75 ? 'warn' : undefined} />
      <Stat label="Streak" value={`x${deal.streak.toFixed(2)}`} />
      <Stat label="Banked" value={usd.format(deal.profile.bank)} tone="good" />
      <StepPill stage={deal.stage} />
      {deal.phase === 'DEAL' && <i className={`hud-patience ${deal.patience < 35 ? 'low' : ''}`} style={{ width: `${Math.max(0, deal.patience)}%` }} />}
    </header>
  );
}
