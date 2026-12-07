import type { DesignMode } from '../model/presets';

const go = (d: DesignMode) => { location.href = `${location.pathname}?d=${d}`; };

/** Landing page: Archive (all earlier options) or New Design (ring jaalis + variable mesh). */
export function Welcome() {
  return (
    <div className="welcome">
      <div className="wc-head">
        <div className="wc-kicker">654 · Fybros, Chennai</div>
        <h1>Facade studies</h1>
      </div>
      <div className="wc-cards">
        <button className="wc-card" onClick={() => go('archive')}>
          <span className="wc-tag">Archive</span>
          <span className="wc-title">Earlier iterations</span>
          <span className="wc-text">Baseline replica, fillet options, canopies, curves and the six GRC jaali options A–F.</span>
        </button>
        <button className="wc-card new" onClick={() => go('new')}>
          <span className="wc-tag">New design</span>
          <span className="wc-title">Circles &amp; mesh</span>
          <span className="wc-text">Circle-based GRC jaalis, motifs spanning pairs of panels, tilted punched discs, and a bronze mesh whose density changes with each side.</span>
        </button>
      </div>
    </div>
  );
}

/** small link back to the welcome page */
export function HomeButton() {
  return <button className="home-btn" onClick={() => { location.href = location.pathname; }} title="Back to the welcome page">⌂ Home</button>;
}
