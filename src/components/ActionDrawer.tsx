import type { Dispatch } from 'react';
import type { DealAction, DealState } from '../game/useDeal';
import { Desk, Garage, Lobby, Summary } from './MetaPanels';
import { DealPanel } from './StagePanels';

interface Props {
  deal: DealState;
  dispatch: Dispatch<DealAction>;
}

export function ActionDrawer({ deal, dispatch }: Props) {
  return (
    <main className="drawer" data-testid="action-drawer">
      {deal.tab === 'Showroom' && (deal.phase === 'LOBBY' ? <Lobby deal={deal} dispatch={dispatch} /> : deal.phase === 'SUMMARY' ? <Summary deal={deal} dispatch={dispatch} /> : <DealPanel deal={deal} dispatch={dispatch} />)}
      {deal.tab === 'My Desk' && <Desk deal={deal} dispatch={dispatch} />}
      {deal.tab === 'My Garage' && <Garage deal={deal} dispatch={dispatch} />}
    </main>
  );
}
