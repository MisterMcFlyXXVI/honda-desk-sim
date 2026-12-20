import type { DealState } from '../game/useDeal';
import { streakLabel } from '../game/progression';
import { DAILY_QUOTA, formatClock, patienceBand, quotaMet, shiftProgress } from '../game/shift-clock';
import { StepPill } from './StepPill';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function Stat({ label, value, tone, testId }: { label: string; value: string; tone?: 'good' | 'warn' | 'shark'; testId?: string }) {
  return (
    <div className="stat" data-testid={testId}>
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ?? ''}`}>{value}</span>
    </div>
  );
}

interface Props {
  deal: DealState;
  muted: boolean;
  onToggleMute: (next: boolean) => void;
}

/** Top HUD: live shift clock, daily quota, mute toggle, CSI, streak combo, banked commission and patience bar. */
export function DealHud({ deal, muted, onToggleMute }: Props) {
  const inDeal = deal.phase === 'DEAL';
  const delivered = deal.shift?.delivered ?? 0;
  const quota = deal.shift?.quota ?? DAILY_QUOTA;
  const band = patienceBand(deal.patience);
  const clock = deal.phase === 'LOBBY' ? 9 * 60 : deal.clockMin;
  const progress = Math.round(shiftProgress(clock) * 100);
  const streak = streakLabel(deal.streak);
  return (
    <header className="hud" data-testid="deal-hud">
      <div className="hud-top">
        <div className="clock-block" data-testid="shift-clock" data-minutes={Math.round(deal.clockMin)} aria-label={`Shift clock ${formatClock(clock)}`}>
          <span className="clock-time">{formatClock(clock)}</span>
          <span className="clock-track" aria-hidden="true">
            <i style={{ width: `${progress}%` }} />
          </span>
        </div>
        <div className={`quota-block ${quotaMet(delivered, quota) ? 'met' : ''}`} data-testid="quota" data-delivered={delivered}>
          <span className="stat-label">Quota{quotaMet(delivered, quota) ? ' met' : ''}</span>
          <span className="quota-line">
            <span className="quota-pips" aria-hidden="true">
              {Array.from({ length: quota }, (_, i) => (
                <i key={i} className={i < Math.min(delivered, quota) ? 'on' : ''} />
              ))}
            </span>
            <b className="quota-text">
              {Math.min(delivered, quota)}/{quota}
            </b>
          </span>
        </div>
        <button
          type="button"
          className={`mute-btn ${muted ? 'off' : ''}`}
          data-testid="mute-toggle"
          aria-label={muted ? 'Unmute sound' : 'Mute sound'}
          aria-pressed={muted}
          onClick={() => onToggleMute(!muted)}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path d="M4 9h3l4-3.5v13L7 15H4z" fill="currentColor" />
            {muted ? (
              <path d="M15.5 9l4.5 6m0-6l-4.5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            ) : (
              <path d="M14.5 8.5a5 5 0 010 7M17.5 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            )}
          </svg>
        </button>
      </div>
      <div className="hud-stats">
        <Stat label="CSI" value={`${deal.csi}%`} tone={deal.csi >= 90 ? 'good' : deal.csi < 75 ? 'warn' : undefined} />
        <Stat label="Streak" value={streak} tone={deal.streak >= 4 ? 'shark' : deal.streak >= 2 ? 'warn' : undefined} testId="hud-streak" />
        <Stat label="Banked" value={usd.format(deal.profile.bank)} tone="good" />
        <StepPill stage={deal.stage} />
      </div>
      {inDeal && (
        <div
          className={`hud-patience-wrap ${band}`}
          data-testid="hud-patience"
          data-band={band}
          data-value={Math.round(deal.patience)}
          role="progressbar"
          aria-label="Customer patience"
          aria-valuenow={Math.max(0, Math.round(deal.patience))}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i className={`hud-patience ${band}`} style={{ width: `${Math.max(0, deal.patience)}%` }} />
        </div>
      )}
      <div className="hud-pops" data-testid="hud-pops" aria-live="polite">
        {deal.pops.map((p) => (
          <span key={p.id} className={`hud-pop ${p.kind}`} data-kind={p.kind}>
            {p.text}
          </span>
        ))}
      </div>
    </header>
  );
}
