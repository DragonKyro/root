import React, { useEffect, useRef, useState } from 'react';
import { useFxPrefs } from './fxPrefs';

let seq = 1;

/** Floating "+N VP" that rises from a score display whenever the value changes. */
export const VpFloat: React.FC<{ vp: number }> = ({ vp }) => {
  const enabled = useFxPrefs((s) => s.enabled);
  const prev = useRef(vp);
  const timers = useRef<number[]>([]);
  const [pops, setPops] = useState<{ id: number; d: number }[]>([]);

  useEffect(() => {
    const d = vp - prev.current;
    prev.current = vp;
    if (d === 0 || !enabled) return;
    const id = seq++;
    setPops((p) => [...p.slice(-2), { id, d }]);
    timers.current.push(window.setTimeout(() => setPops((p) => p.filter((x) => x.id !== id)), 1250));
  }, [vp, enabled]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  return (
    <>
      {pops.map((p) => (
        <span key={p.id} className={`vp-float${p.d < 0 ? ' is-loss' : ''}`} aria-hidden="true">
          {p.d > 0 ? `+${p.d}` : p.d}
        </span>
      ))}
    </>
  );
};
