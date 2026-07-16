import type { SitePlan } from '../lib/plan';
import { totalTravelMin } from '../lib/plan';
import { fmtDuration } from '../engine/flyability';

interface Props {
  plans: SitePlan[];
  onSelect: (takeoffId: string) => void;
  moreWithPlus5: number; // sites that would appear with +5 km/h wind tolerance
}

function fmtTime(d: Date | null): string {
  if (!d) return '–';
  return d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
}

export default function PlanList({ plans, onSelect, moreWithPlus5 }: Props) {
  return (
    <>
      {plans.length === 0 ? (
        <p className="plan-empty">No reachable takeoffs within your wind tolerance.</p>
      ) : (
        <ol className="plan-list">
          {plans.map((p) => {
            const total = totalTravelMin(p);
            return (
              <li key={p.takeoff.id}>
                <button className="plan-item" onClick={() => onSelect(p.takeoff.id)}>
                  <span className={`dot ${p.assessment.status}`} />
                  <span className="plan-main">
                    <span className="plan-name">
                      {p.takeoff.name}
                      {p.takeoff.hikeAndFly && <span className="tri"> ▲</span>}
                    </span>
                    <span className="plan-detail">
                      {total != null ? `${p.rough ? '~' : ''}${fmtDuration(total)} total` : 'travel time ?'}
                      {p.stop ? ` · via ${p.stop.name}` : ''}
                    </span>
                  </span>
                  <span className="plan-eta">
                    <span className="plan-eta-time">{fmtTime(p.eta)}</span>
                    <span className="plan-eta-label">arrival</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {moreWithPlus5 > 0 && (
        <p className="tolerance-hint">
          +5 km/h wind tolerance would show <strong>{moreWithPlus5}</strong> more takeoff
          {moreWithPlus5 === 1 ? '' : 's'}.
        </p>
      )}
    </>
  );
}
