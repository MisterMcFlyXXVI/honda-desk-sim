import { useEffect, useRef, type Dispatch, type ReactNode } from 'react';
import { findVehicle } from '../data/catalog';
import { USED_FACTS } from '../data/used-facts';
import { csiBand, has } from '../game/progression';
import { coverageActive, evaluateFi, factoryCoverage, outTheDoor, PRODUCTS, productPrice, TERMS, TIERS, unitAge, USED_APR_ADDER, vscEligible } from '../game/finance';
import { MOOD_LINE, moodFor } from '../game/mood';
import { totalOut, type SuspectLine } from '../game/quotes';
import { patienceBand } from '../game/shift-clock';
import type { CurrentDeal, DealAction, DealState } from '../game/useDeal';
import { CustomerAvatar } from './CustomerAvatar';
import { formatClock } from '../game/shift-clock';

export interface PanelProps {
  deal: DealState;
  cur: CurrentDeal;
  dispatch: Dispatch<DealAction>;
}

export const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** Answers within 6 seconds of seeing the prompt count as fast and bump the streak combo. */
const FAST_MS = 6000;
function useFastTimer(...resetOn: (string | number)[]) {
  const start = useRef(Date.now());
  useEffect(() => {
    start.current = Date.now();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, resetOn);
  return () => Date.now() - start.current <= FAST_MS;
}

function Toast({ deal }: { deal: DealState }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const text = deal.feedback?.text;
  // New feedback can land below the fold of the scrolling drawer: bring it into view.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, [text]);
  if (!deal.feedback) return null;
  return (
    <p ref={ref} className={`toast ${deal.feedback.ok ? 'ok' : 'bad'}`} role="status" data-testid="feedback">
      {deal.feedback.text}
    </p>
  );
}

export function CustomerStrip({ deal, cur }: { deal: DealState; cur: CurrentDeal }) {
  const c = cur.customer;
  const n = deal.shift ? `${deal.shift.index + 1}/${deal.shift.customers.length}` : '';
  const mood = moodFor(cur, deal.patience);
  const band = patienceBand(deal.patience);
  return (
    <div className={`cust-strip ${cur.walked ? 'walked' : ''}`} data-testid="customer-strip" data-mood={mood}>
      <CustomerAvatar name={c.name} avatar={c.avatar} mood={mood} />
      <div className="cust-main">
        <div className="cust-name">
          <strong>{c.name}</strong>
          <span className={`tag ${c.type}`}>{c.type === 'new' ? 'NEW' : 'USED'}</span>
          <span className={`mood-badge ${mood.toLowerCase()}`} data-testid="mood">
            {mood}
          </span>
          <span className="dim">{n}</span>
        </div>
        <div
          className={`meter ${band}`}
          data-testid="patience"
          data-band={band}
          data-value={Math.round(deal.patience)}
          role="progressbar"
          aria-label="Customer patience"
          aria-valuenow={Math.max(0, Math.round(deal.patience))}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i className={band} style={{ width: `${Math.max(0, deal.patience)}%` }} />
        </div>
        <p className="mood-line">{MOOD_LINE[mood]}</p>
      </div>
    </div>
  );
}

function WalkedCard({ deal, dispatch }: { deal: DealState; dispatch: Dispatch<DealAction> }) {
  return (
    <>
      <div className="card">
        <h2>They walked.</h2>
        <Toast deal={deal} />
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => dispatch({ type: 'NEXT_CUSTOMER' })}>
          Next customer
        </button>
      </div>
    </>
  );
}

export function Discovery({ deal, cur, dispatch }: PanelProps) {
  const c = cur.customer;
  const fast = useFastTimer(cur.customer.id);
  const sel = deal.previewId && c.candidates.some((x) => x.id === deal.previewId && !cur.disabled.includes(x.id)) ? deal.previewId : null;
  return (
    <>
      <div className="card tight">
        <p className="quote" data-testid="customer-line">
          {c.line}
        </p>
      </div>
      <Toast deal={deal} />
      <div className="cand-grid" role="radiogroup" aria-label="Vehicles to show">
        {c.candidates.map((x) => {
          const off = cur.disabled.includes(x.id);
          return (
            <button key={x.id} role="radio" aria-checked={sel === x.id} disabled={off} className={`cand ${sel === x.id ? 'on' : ''}`} onClick={() => dispatch({ type: 'PREVIEW', id: x.id })}>
              <strong>{x.label}</strong>
              <span className="cand-row">
                <span>{x.sub}</span>
                <span className="price">{usd(x.price)}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="actions">
        <button className="btn primary" disabled={!sel} onClick={() => sel && dispatch({ type: 'PICK', id: sel, fast: fast() })}>
          Recommend this one
        </button>
      </div>
    </>
  );
}

function SpecSheet({ cur }: { cur: CurrentDeal }) {
  const t = cur.customer.target;
  const v = t.kind === 'new' ? findVehicle(t.id) : undefined;
  return (
    <div className="card sheet" data-testid="spec-sheet">
      <h3>Spec sheet · {t.label}</h3>
      {v ? (
        <ul className="specs">
          <li>{v.powertrain.horsepower} hp / {v.powertrain.torque_lb_ft} lb-ft · {v.powertrain.drivetrain}</li>
          <li>Towing {v.powertrain.towing_lbs.toLocaleString('en-US')} lb · {v.powertrain.mpg_city_hwy_comb.join('/')} mpg</li>
          <li>Honda Sensing ({v.features.honda_sensing.length}): {v.features.honda_sensing.join(', ')}</li>
          {v.features.key_upgrades_over_prior_trim.length > 0 && <li>Adds: {v.features.key_upgrades_over_prior_trim.join('; ')}</li>}
          <li>vs 2026: {v.features.delta_from_prior_year}</li>
        </ul>
      ) : (
        <ul className="specs">
          {USED_FACTS.filter((f) => f.model === t.model && f.year === t.year).map((f) => (
            <li key={f.prompt}>{f.prompt} {f.correct}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Walkaround({ deal, cur, dispatch }: PanelProps) {
  const q = cur.questions[cur.qIndex];
  const fast = useFastTimer(cur.customer.id, cur.qIndex);
  if (!q) return null;
  const done = cur.answer !== null;
  const last = cur.qIndex + 1 >= cur.questions.length;
  return (
    <>
      <div className="popup" role="dialog" aria-label="Walkaround question" data-testid="walkaround-popup">
        <div className="popup-head">
          <span>{q.review ? 'REVIEW · missed earlier' : 'WALKAROUND'}</span>
          <span>
            Q{cur.qIndex + 1}/{cur.questions.length}
          </span>
        </div>
        <p className="popup-q">{q.prompt}</p>
        <div className={`choices ${q.choices.every((c) => c.length <= 16) ? 'grid' : ''}`}>
          {q.choices.map((ch, i) => {
            const state = !done ? '' : i === q.correct ? 'right' : i === cur.answer ? 'wrong' : 'dim';
            return (
              <button key={ch} className={`choice ${state}`} disabled={done} onClick={() => dispatch({ type: 'ANSWER', index: i, fast: fast() })}>
                {ch}
              </button>
            );
          })}
        </div>
      </div>
      <Toast deal={deal} />
      {cur.sheetOpen && <SpecSheet cur={cur} />}
      <div className="actions">
        {has(deal.profile, 'monitors') && (
          <button className="btn ghost" onClick={() => dispatch({ type: 'TOGGLE_SHEET' })}>
            {cur.sheetOpen ? 'Hide specs' : 'Spec Sheet'}
          </button>
        )}
        <button className="btn primary" disabled={!done} onClick={() => dispatch({ type: 'NEXT_QUESTION' })}>
          {last ? 'To price' : 'Next question'}
        </button>
      </div>
    </>
  );
}

/** Interactive Competing Quote Sheet: tap suspect lines to flag them, then slam a stamp. */
export function PriceMatch({ deal, cur, dispatch }: PanelProps) {
  const q = cur.quote;
  const t = cur.customer.target;
  const decided = cur.choice !== null;
  const fast = useFastTimer(cur.customer.id);
  const docText = q.doc === 'written-signed' ? 'Written & signed' : q.doc === 'screenshot' ? 'Text screenshot, unsigned' : 'Verbal only';
  const vinDiffers = q.vin !== t.vin;
  const rows: { line: SuspectLine; label: string; ours: ReactNode; theirs: ReactNode }[] = [
    { line: 'year', label: 'Year', ours: t.year, theirs: q.year },
    { line: 'trim', label: 'Trim', ours: `${t.model} ${t.trim}`.trim(), theirs: `${q.model} ${q.trim}`.trim() },
    {
      line: 'equipment',
      label: 'Equipment',
      ours: t.options.map((o) => <div key={o}>{o}</div>),
      theirs: q.options.map((o) => <div key={o}>{o}</div>),
    },
    { line: 'fees', label: 'Fees', ours: 'None', theirs: q.fees.length ? q.fees.map((f) => <div key={f.label}>{f.label} {usd(f.amount)}</div>) : 'None' },
    { line: 'doc', label: 'Doc', ours: 'Fixed price', theirs: docText },
  ];
  const resultText = cur.stamp ? (cur.stamp.delta > 0 ? `+$${cur.stamp.delta} SPIFF` : cur.stamp.delta < 0 ? `-$${Math.abs(cur.stamp.delta)} GROSS` : 'NO SPIFF') : '';
  return (
    <>
      <p className="quote sm" style={{ margin: 0 }}>
        &quot;{q.dealer} says they beat us. Check the sheet · {formatClock(deal.clockMin)}.&quot;
      </p>
      <div className={`card quote-sheet ${decided ? 'decided' : ''}`} data-testid="quote-sheet" data-dealer={q.dealer}>
        <div className="sheet-title">
          COMPETING QUOTE SHEET <span className="dim">· tap suspect lines</span>
        </div>
        <div className="ws-head">
          <span />
          <b>Our unit</b>
          <b>{q.dealer}</b>
        </div>
        <div className="ws-row ws-info" data-testid="quote-vin">
          <span className="ws-label">VIN</span>
          <span className="ws-ours">
            <code>{t.vin}</code>
          </span>
          <span className="ws-theirs">
            <code>{q.vin}</code>
            {vinDiffers && <em className="ws-note">Dealer Trade / Locate Check</em>}
          </span>
        </div>
        {rows.map((r) => {
          const on = cur.flagged.includes(r.line);
          return (
            <button
              type="button"
              key={r.line}
              className={`ws-row tappable ${on ? 'flagged' : ''}`}
              data-line={r.line}
              data-flagged={on ? 'true' : 'false'}
              aria-pressed={on}
              aria-label={`${r.label} line, ${on ? 'flagged' : 'not flagged'}`}
              disabled={decided}
              onClick={() => dispatch({ type: 'FLAG_LINE', line: r.line })}
            >
              <span className="ws-label">
                {r.label}
                {on && (
                  <b className="ws-flag" aria-hidden="true">
                    !
                  </b>
                )}
              </span>
              <span className="ws-ours">{r.ours}</span>
              <span className="ws-theirs">{r.theirs}</span>
            </button>
          );
        })}
        <div className="ws-row">
          <span className="ws-label">Price</span>
          <span>{usd(t.price)}</span>
          <span>{usd(q.price)}</span>
        </div>
        {decided && (
          <div className="ws-row total">
            <span className="ws-label">Total</span>
            <span>{usd(t.price)}</span>
            <span>{usd(totalOut(q))}</span>
          </div>
        )}
      </div>
      {decided && cur.stamp && (
        <div
          className={`stamp ${cur.stamp.ok ? 'green' : 'red'}`}
          data-testid="stamp"
          data-result={cur.stamp.ok ? 'green' : 'red'}
          data-choice={cur.stamp.choice}
          role="status"
          aria-label={`${cur.stamp.label}: ${cur.stamp.ok ? 'correct' : 'wrong'}`}
        >
          <b>{cur.stamp.label}</b>
          <span>{cur.stamp.ok ? 'CLEAN STAMP' : 'BAD CALL'}</span>
          <em>{resultText}</em>
        </div>
      )}
      <Toast deal={deal} />
      <div className="actions">
        {!decided ? (
          <>
            <button type="button" className="btn stamp-btn hold" data-testid="stamp-hold" onClick={() => dispatch({ type: 'STAMP', choice: 'HOLD', fast: fast() })}>
              HOLD FIXED PRICE
            </button>
            <button type="button" className="btn stamp-btn match" data-testid="stamp-match" onClick={() => dispatch({ type: 'STAMP', choice: 'MATCH', fast: fast() })}>
              MATCH PRICE
            </button>
          </>
        ) : (
          <button className="btn primary" onClick={() => dispatch({ type: 'TO_FI' })}>
            To F&amp;I menu
          </button>
        )}
      </div>
    </>
  );
}

export function Fi({ deal, cur, dispatch }: PanelProps) {
  const c = cur.customer;
  const t = c.target;
  const used = t.kind === 'used';
  const unit = unitAge(t.kind, t.year, t.mileage);
  const eligible = vscEligible(unit);
  const fast = useFastTimer(cur.customer.id);
  const [bb, pt] = factoryCoverage(unit);
  const f = cur.fi;
  const done = f.result !== null;
  const preview = f.tier && f.term ? evaluateFi(c, { price: cur.dealPrice, used, tier: f.tier, term: f.term, products: f.products, vscOffered: !!f.vscAnswer, unit }) : null;
  const cov = (x: typeof bb) => (coverageActive(x) ? `${x.monthsLeft} mo / ${x.milesLeft.toLocaleString('en-US')} mi left` : 'expired');
  return (
    <>
      <div className="card">
        <h2>F&amp;I menu</h2>
        <p className="dim sm">
          Score {c.creditScore} · {usd(cur.dealPrice)} + tax/fees est. = {usd(outTheDoor(cur.dealPrice))} · Down {usd(c.cashDown)} · Max payment {usd(c.monthlyMax)}/mo
        </p>
        <h3>Warranty check</h3>
        <ul className="specs">
          <li>{bb.label}: {cov(bb)}</li>
          <li>{pt.label}: {cov(pt)}</li>
          <li>{used ? `${t.year} · ${t.mileage.toLocaleString('en-US')} mi` : 'New: 0 mi'}</li>
        </ul>
        <p className="sm">Is this unit eligible for Honda Care VSC?</p>
        <div className="row">
          <button className={`btn ${f.vscAnswer === true ? 'sel' : ''}`} disabled={done} onClick={() => dispatch({ type: 'FI_VSC', answer: true })}>
            Eligible
          </button>
          <button className={`btn ${f.vscAnswer === false ? 'sel' : ''}`} disabled={done} onClick={() => dispatch({ type: 'FI_VSC', answer: false })}>
            Not eligible
          </button>
        </div>
        {done && <p className="dim sm">Answer: {eligible ? 'eligible (under 3 yr / 36,000 mi)' : 'not eligible (3 yr / 36,000 mi limit)'}</p>}
      </div>
      <div className="card">
        <h3>APR tier (training rates{used ? `, used +${USED_APR_ADDER}` : ''})</h3>
        <div className="chips" role="radiogroup" aria-label="APR tier">
          {TIERS.map((x) => (
            <button key={x.id} role="radio" aria-checked={f.tier === x.id} className={`chip ${f.tier === x.id ? 'sel' : ''}`} disabled={done} onClick={() => dispatch({ type: 'FI_TIER', tier: x.id })}>
              <b>{x.label}</b>
              <span>{x.scoreRange}</span>
              <span>{(x.apr + (used ? USED_APR_ADDER : 0)).toFixed(1)}%</span>
            </button>
          ))}
        </div>
        <h3>Term</h3>
        <div className="chips" role="radiogroup" aria-label="Term">
          {TERMS.map((x) => (
            <button key={x} role="radio" aria-checked={f.term === x} className={`chip ${f.term === x ? 'sel' : ''}`} disabled={done} onClick={() => dispatch({ type: 'FI_TERM', term: x })}>
              <b>{x}</b>
              <span>months</span>
            </button>
          ))}
        </div>
        <h3>Protection</h3>
        {PRODUCTS.map((p) => {
          const locked = p.id === 'VSC' && !f.vscAnswer;
          return (
            <button key={p.id} className={`prod ${f.products.includes(p.id) ? 'sel' : ''}`} aria-pressed={f.products.includes(p.id)} disabled={done || locked} onClick={() => dispatch({ type: 'FI_PRODUCT', id: p.id })}>
              <b>{p.name}</b>
              <span>{usd(productPrice(p, used))}</span>
              <em>{locked ? 'Answer the eligibility check "Eligible" to offer this' : p.blurb}</em>
            </button>
          );
        })}
        {preview && (
          <p className={`pay ${preview.withinBudget ? 'ok' : 'bad'}`} data-testid="payment">
            {usd(preview.monthly)}/mo at {preview.apr}% · limit {usd(c.monthlyMax)}
          </p>
        )}
      </div>
      <Toast deal={deal} />
      <div className="actions">
        {!done ? (
          <button className="btn primary" disabled={f.vscAnswer === null || !f.tier || !f.term} onClick={() => dispatch({ type: 'FI_SUBMIT', fast: fast() })}>
            Present &amp; close
          </button>
        ) : (
          <button className="btn primary" onClick={() => dispatch({ type: 'TO_DELIVERY' })}>
            Deliver the car
          </button>
        )}
      </div>
    </>
  );
}

export function Delivery({ deal, cur, dispatch }: PanelProps) {
  const p = cur.payout;
  const last = deal.shift ? deal.shift.index + 1 >= deal.shift.customers.length : true;
  const stars = Math.max(1, Math.round(deal.csi / 20));
  return (
    <>
      <div className="card" data-testid="delivery">
        <h2>Delivery &amp; CSI survey</h2>
        <p className="quote">&quot;Thanks, {cur.customer.name.split(' ')[0]} drove off happy.&quot;</p>
        <p className="survey">
          {'★'.repeat(stars)}
          {'☆'.repeat(5 - stars)} <b>{deal.csi}%</b> <span className="dim">{csiBand(deal.csi)}</span>
        </p>
        {p && (
          <ul className="specs pay-list">
            <li>
              Base {usd(p.base)} + products {usd(p.products)}
              {p.spiff > 0 ? ` + spiffs ${usd(p.spiff)}` : ''}
            </li>
            <li>
              CSI x{p.csiMult} · Streak {p.streakMult}x{p.plaque > 1 ? ' · Plaque x1.1' : ''}
            </li>
            {cur.penalty > 0 && <li>Quote mistakes -{usd(cur.penalty)}</li>}
            <li className="total-line">Commission {usd(p.total)}</li>
          </ul>
        )}
      </div>
      <div className="actions">
        <button className="btn primary" onClick={() => dispatch({ type: 'NEXT_CUSTOMER' })}>
          {last ? 'End shift' : 'Next customer'}
        </button>
      </div>
    </>
  );
}

export function DealPanel(p: { deal: DealState; dispatch: Dispatch<DealAction> }) {
  const cur = p.deal.cur;
  if (!cur) return null;
  const props = { deal: p.deal, cur, dispatch: p.dispatch };
  return (
    <>
      <CustomerStrip deal={p.deal} cur={cur} />
      {cur.walked ? (
        <WalkedCard deal={p.deal} dispatch={p.dispatch} />
      ) : p.deal.stage === 'DISCOVERY' ? (
        <Discovery {...props} />
      ) : p.deal.stage === 'WALKAROUND' ? (
        <Walkaround {...props} />
      ) : p.deal.stage === 'PRICE MATCH' ? (
        <PriceMatch {...props} />
      ) : p.deal.stage === 'F&I' ? (
        <Fi {...props} />
      ) : (
        <Delivery {...props} />
      )}
    </>
  );
}
