import type { SitePlan } from '../lib/plan';

interface Props {
  plans: SitePlan[];
  onSelect: (takeoffId: string) => void;
}

function fmtTime(d: Date | null): string {
  if (!d) return '–';
  return d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
}

export default function PlanList({ plans, onSelect }: Props) {
  if (!plans.length) {
    return <p className="plan-empty">No reachable takeoffs with usable conditions found.</p>;
  }
  return (
    <ol className="plan-list">
      {plans.map((p) => (
        <li key={p.takeoff.id}>
          <button className="plan-item" onClick={() => onSelect(p.takeoff.id)}>
            <span className={`dot ${p.assessment.status}`} />
            <span className="plan-main">
              <span className="plan-name">
                {p.takeoff.name}
                {p.takeoff.hikeAndFly && <span className="tri"> ▲</span>}
              </span>
              <span className="plan-detail">
                {p.rough ? '~' : ''}
                {p.transitMin != null ? `${p.transitMin}′ transit` : 'transit ?'} · {p.hikeMin}′ hike
                {p.stop ? ` from ${p.stop.name}` : ''}
              </span>
            </span>
            <span className="plan-eta">
              <span className="plan-eta-time">{fmtTime(p.eta)}</span>
              <span className="plan-eta-label">arrival</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
