import { useEffect, useRef } from 'react';
import { useStore } from '../lib/store';
import { cx } from '../lib/util';
import { Cosmos } from './Cosmos';
import { installPlusEffects } from './effects';
import { plusOn, setPlus } from './plus';

/** Interrupteur « Atlas+ » de la barre latérale. */
export function PlusSwitch() {
  const on = useStore((s) => plusOn(s.settings));
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={ref}
      className={cx('plus-switch', on && 'on')}
      role="switch"
      aria-checked={on}
      title={on ? 'Revenir à l’interface classique, plus légère' : 'Passer à Atlas+ : interface animée (plus gourmande pour la carte graphique)'}
      onClick={() => setPlus(!on, ref.current)}
    >
      <span className="ps-label">
        <svg viewBox="0 0 24 24" className="ps-star" aria-hidden>
          <path d="M12 2.5l2.2 6.6 6.8.4-5.4 4.2 1.9 6.8L12 16.6l-5.5 3.9 1.9-6.8L3 9.5l6.8-.4Z" />
        </svg>
        <span>Atlas<b>+</b></span>
      </span>
      <span className="ps-state">{on ? 'activé' : 'désactivé'}</span>
      <span className="ps-track">
        <span className="ps-knob" />
      </span>
    </button>
  );
}

/** Couches propres à Atlas+ : fond cosmique et effets du pointeur. */
export function PlusLayer({ still }: { still: boolean }) {
  useEffect(() => installPlusEffects(), []);
  return <Cosmos still={still} />;
}
