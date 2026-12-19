import { useDeal } from './game/useDeal';
import { CATALOG, findVehicle } from './data/catalog';
import { ShowroomCanvas } from './components/ShowroomCanvas';
import { DealHud } from './components/DealHud';
import { ActionDrawer } from './components/ActionDrawer';
import { TabBar } from './components/TabBar';

export function App() {
  const [deal, dispatch] = useDeal();
  const vehicle = findVehicle(deal.vehicleId) ?? CATALOG[0];
  const paint = vehicle?.visuals.paint_options.find((p) => p.code === deal.paintCode) ?? vehicle?.visuals.paint_options[0];
  return (
    <div className="app">
      {vehicle && paint && (
        <ShowroomCanvas
          vehicle={vehicle}
          paint={paint}
          preset={deal.cameraPreset}
          onPreset={(preset) => dispatch({ type: 'SET_CAMERA', preset })}
        />
      )}
      <DealHud deal={deal} />
      <section className="bottom">
        <ActionDrawer deal={deal} dispatch={dispatch} />
        <TabBar active={deal.tab} onChange={(tab) => dispatch({ type: 'SET_TAB', tab })} />
      </section>
    </div>
  );
}
