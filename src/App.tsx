import { useDeal } from './game/useDeal';
import { ShowroomCanvas } from './components/ShowroomCanvas';
import { DealHud } from './components/DealHud';
import { ActionDrawer } from './components/ActionDrawer';
import { TabBar } from './components/TabBar';

export function App() {
  const [deal, dispatch] = useDeal();
  return (
    <div className="app">
      <ShowroomCanvas />
      <DealHud deal={deal} />
      <section className="bottom">
        <ActionDrawer deal={deal} dispatch={dispatch} />
        <TabBar active={deal.tab} onChange={(tab) => dispatch({ type: 'SET_TAB', tab })} />
      </section>
    </div>
  );
}
