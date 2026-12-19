import { useEffect, useRef, type Dispatch } from 'react';
import { findVehicle } from '../data/catalog';
import { USED_FACTS } from '../data/used-facts';
import { csiBand, has } from '../game/progression';
import { coverageActive, evaluateFi, factoryCoverage, outTheDoor, PRODUCTS, productPrice, TERMS, TIERS, unitAge, USED_APR_ADDER, vscEligible } from '../game/finance';
import { totalOut } from '../game/quotes';
import type { CurrentDeal, DealAction, DealState } from '../game/useDeal';

export interface PanelProps {
  deal: DealState;
  cur: CurrentDeal;
  dispatch: Dispatch<DealAction>;
}

export const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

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
  return (
    <div className="cust-strip" data-testid="customer-strip">
      <div className="cust-name">
        <strong>{c.name}</strong>
        <span className={`tag ${c.type}`}>{c.type === 'new' ? 'NEW' : 'USED'}</span>
        <span className="dim">{n}</span>
      </div>
      <div className="meter" role="progressbar" aria-label="Customer patience" aria-valuenow={Math.max(0, Math.round(deal.patience))} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${Math.max(0, deal.patience)}%` }} className={deal.patience < 35 ? 'low' : ''} />
      </div>
    </div>
  );
}

function WalkedCard({ deal, dispatch }: { deal: DealState; dispatch: Dispatch<DealAction> }) {
  return (
    <>
      <div className="card">
        <h2>Customer left</h2>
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
  const sel = deal.previewId && c.candidates.some((x) => x.id === deal.previewId && !cur.disabled.includes(x.id)) ? deal.previewId : null;
  return (
    <>
      <div className="card tight">
        <p className="quote" data-testid="customer-line">{c.line}</p>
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
        <button className="btn primary" disabled={!sel} onClick={() => sel && dispatch({ type: 'PICK', id: sel })}>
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
              <button key={ch} className={`choice ${state}`} disabled={done} onClick={() => dispatch({ type: 'ANSWER', index: i })}>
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

export function PriceMatch({ deal, cur, dispatch }: PanelProps) {
  const q = cur.quote;
  const t = cur.customer.target;
  const decided = cur.choice !== null;
  const docText = q.doc === 'written-signed' ? 'Written & signed' : q.doc === 'screenshot' ? 'Text screenshot, unsigned' : 'Verbal only';
  const rows: [string, React.ReactNode, React.ReactNode][] = [
    ['VIN', <code key="a">{t.vin}</code>, <code key="b">{q.vin}</code>],
    ['Year', t.year, q.year],
    ['Model / trim', `${t.model} ${t.trim}`.trim(), `${q.model} ${q.trim}`.trim()],
    ['Price', usd(t.price), usd(q.price)],
    ['Fees', 'None', q.fees.length ? q.fees.map((f) => <div key={f.label}>{f.label} {usd(f.amount)}</div>) : 'None'],
    ['Document', 'Our fixed price', docText],
    ['Options', t.options.map((o) => <div key={o}>{o}</div>), q.options.map((o) => <div key={o}>{o}</div>)],
  ];
  return (
    <>
      <p className="quote sm" style={{ margin: 0 }}>"{q.dealer} quoted me less. Will you match it?"</p>
      <div className="card ws" data-testid="worksheet">
        <div className="ws-head">
          <span />
          <b>Our unit</b>
          <b>{q.dealer}</b>
        </div>
        {rows.map(([k, a, b]) => (
          <div className="ws-row" key={k}>
            <span className="dim">{k}</span>
            <span>{a}</span>
            <span>{b}</span>
          </div>
        ))}
        {decided && <div className="ws-row total"><span className="dim">Their total</span><span /><span>{usd(totalOut(q))}</span></div>}
      </div>
      <Toast deal={deal} />
      <div className="actions">
        {!decided ? (
          <>
            <button className="btn" onClick={() => dispatch({ type: 'QUOTE', choice: 'HOLD' })}>
              Hold Fixed Price
            </button>
            <button className="btn primary" onClick={() => dispatch({ type: 'QUOTE', choice: 'MATCH' })}>
              Price Match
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
          <button className="btn primary" disabled={f.vscAnswer === null || !f.tier || !f.term} onClick={() => dispatch({ type: 'FI_SUBMIT' })}>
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
        <p className="quote">"Thanks, {cur.customer.name.split(' ')[0]} drove off happy."</p>
        <p className="survey">
          {'★'.repeat(stars)}
          {'☆'.repeat(5 - stars)} <b>{deal.csi}%</b> <span className="dim">{csiBand(deal.csi)}</span>
        </p>
        {p && (
          <ul className="specs pay-list">
            <li>Base {usd(p.base)} + products {usd(p.products)}</li>
            <li>CSI x{p.csiMult} · Streak x{p.streakMult.toFixed(2)}{p.plaque > 1 ? ' · Plaque x1.1' : ''}</li>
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
