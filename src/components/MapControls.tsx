interface Props {
  opacity: number;             // 0..1
  onOpacity: (v: number) => void;
  showStations: boolean;
  onShowStations: (v: boolean) => void;
  onRecenter: () => void;
}

/** Floating control stack, bottom-right of the map. */
export default function MapControls({
  opacity, onOpacity, showStations, onShowStations, onRecenter,
}: Props) {
  return (
    <div className="map-controls">
      <button
        className={`mc-btn ${showStations ? 'active' : ''}`}
        onClick={() => onShowStations(!showStations)}
        title="Show public transport stops"
        aria-label="Toggle public transport stops"
        aria-pressed={showStations}
      >
        🚏
      </button>
      <button
        className="mc-btn"
        onClick={onRecenter}
        title="Zoom to my location"
        aria-label="Zoom to my location"
      >
        🎯
      </button>
      <div className="mc-slider" title={`Map opacity: ${Math.round(opacity * 100)}%`}>
        <input
          type="range"
          min={10}
          max={100}
          value={Math.round(opacity * 100)}
          onChange={(e) => onOpacity(Number(e.target.value) / 100)}
          aria-label="Map opacity"
        />
      </div>
    </div>
  );
}
