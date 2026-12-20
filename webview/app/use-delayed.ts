import { useEffect, useState } from 'react';

/** Show after `ms` so fast loads do not flicker (release plan 6.2). */
export function useDelayed(show: boolean, ms = 150) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!show) { setVisible(false); return; }
    const t = window.setTimeout(() => setVisible(true), ms);
    return () => window.clearTimeout(t);
  }, [show, ms]);
  return visible;
}