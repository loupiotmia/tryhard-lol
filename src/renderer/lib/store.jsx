// État global minimal : route courante, message temporaire, compteur de rafraîchissement après synchro.

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const Ctx = createContext(null);

export function StoreProvider({ children }) {
  const [route, setRoute] = useState({ name: 'home', params: {} });
  const [toast, setToast] = useState(null);
  const [version, setVersion] = useState(0);
  const timer = useRef();

  const navigate = useCallback((name, params = {}) => setRoute({ name, params }), []);
  const notify = useCallback((text, err = false) => {
    setToast({ text, err });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), err ? 6000 : 2500);
  }, []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  return <Ctx.Provider value={{ route, navigate, toast, notify, version, bump }}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

/** Charge une donnée asynchrone ; recharge quand deps ou la version globale changent. */
export function useLoad(fn, deps = []) {
  const { version, notify } = useStore();
  const [state, setState] = useState({ data: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    fn().then((data) => alive && setState({ data, loading: false }), (e) => { if (alive) { setState({ data: null, loading: false }); notify(clean(e), true); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

/** Message d'erreur lisible : Electron préfixe « Error invoking remote method … ». */
export const clean = (e) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** Exécute une action, affiche l'erreur éventuelle, puis rafraîchit l'écran. */
export function useAction() {
  const { notify, bump } = useStore();
  return useCallback(async (fn, okText) => {
    try {
      const r = await fn();
      if (okText) notify(okText);
      bump();
      return r;
    } catch (e) {
      notify(clean(e), true);
      return undefined;
    }
  }, [notify, bump]);
}
