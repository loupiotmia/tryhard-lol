import { useEffect, useMemo, useState } from 'react';
import { IconRefresh } from '@tabler/icons-react';
import { NAV, NAV_EXTRA } from './components/nav.js';
import { useStore, useLoad, useAction, clean } from './lib/store.jsx';
import { setChampNames } from './lib/format.js';
import Home from './screens/Home.jsx';
import Roadmap from './screens/Roadmap.jsx';
import Axes from './screens/Axes.jsx';
import Planning from './screens/Planning.jsx';
import Journal from './screens/Journal.jsx';
import Review from './screens/Review.jsx';
import MapScreen from './screens/MapScreen.jsx';
import Structures from './screens/Structures.jsx';
import Champions from './screens/Champions.jsx';
import Exports from './screens/Exports.jsx';
import Settings from './screens/Settings.jsx';
import Onboarding from './screens/Onboarding.jsx';
import ChampSelect from './screens/ChampSelect.jsx';
import Palette from './components/Palette.jsx';
import QuickError from './components/QuickError.jsx';

const SCREENS = { home: Home, roadmap: Roadmap, axes: Axes, planning: Planning, journal: Journal, review: Review, map: MapScreen, structures: Structures, champions: Champions, exports: Exports, settings: Settings, champselect: ChampSelect };

export default function App() {
  const { route, navigate, toast, notify, bump, version } = useStore();
  const [palette, setPalette] = useState(false);
  const [quickError, setQuickError] = useState(false);
  const [sync, setSync] = useState(null);
  const [keyStatus, setKeyStatus] = useState(null);
  const [champSel, setChampSel] = useState(null);
  const act = useAction();
  const boot = useLoad(async () => ({
    onboarded: await window.api.settings.get('onboarding_done', false),
    theme: await window.api.settings.get('theme', 'dark'),
    pending: await window.api.sv('pendingJournal'),
    key: await window.api.key.status(),
  }), []);

  useEffect(() => {
    window.api.ddragon.champions().then((c) => { setChampNames(c.byId); bump(); }).catch(() => {});
    const offs = [
      window.api.on('sync:progress', (p) => setSync(p)),
      window.api.on('sync:done', (r) => { setSync(null); if (!r.ok) notify(r.message, true); else if (r.newGames) notify(`${r.newGames} nouvelle${r.newGames > 1 ? 's' : ''} partie${r.newGames > 1 ? 's' : ''}${r.stomped ? ` · ${r.stomped} stomp${r.stomped > 1 ? 's' : ''}, fiche faite d’office` : ''}`); bump(); }),
      window.api.on('key:status', setKeyStatus),
      window.api.on('scrim:imported', () => { notify('Scrim importé du client : complète le nom de l’équipe adverse dans Structures › Scrims'); bump(); }),
      window.api.on('champselect', (d) => { setChampSel(d); if (d) navigate('champselect'); }),
    ];
    return () => offs.forEach((f) => f());
  }, [bump, notify, navigate]);

  useEffect(() => {
    const theme = boot.data?.theme ?? 'dark';
    document.documentElement.dataset.theme = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  }, [boot.data?.theme, version]);

  useEffect(() => {
    const k = (e) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
      if (e.ctrlKey && e.key.toLowerCase() === 'e') { e.preventDefault(); setQuickError(true); }
      if (e.altKey && /^[1-8]$/.test(e.key)) navigate(NAV[Number(e.key) - 1][0]);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [navigate]);

  const key = keyStatus ?? boot.data?.key;
  const Screen = SCREENS[route.name] ?? Home;
  const counts = useMemo(() => ({ journal: boot.data?.pending || null }), [boot.data]);

  if (boot.loading) return null;
  if (!boot.data?.onboarded) return <Onboarding onDone={() => { boot.reload(); bump(); }} />;

  const navBtn = ([k, label, Icon], i) => (
    <button key={k} className={`nav ${route.name === k ? 'active' : ''}`} onClick={() => navigate(k)} title={i != null ? `alt+${i + 1}` : undefined}>
      <Icon size={16} stroke={1.5} /> {label}
      {counts[k] ? <span className="count">{counts[k]}</span> : null}
    </button>
  );

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Navigation">
        <div className="logo"><b>tryhard</b><span>.app</span></div>
        {NAV.map((n, i) => navBtn(n, i))}
        <div className="nav-sep" />
        {NAV_EXTRA.map((n) => navBtn(n))}
        <div className="spacer" />
        <button className="nav" onClick={() => act(() => window.api.riot.sync())} disabled={!!sync} title="Synchroniser maintenant">
          <IconRefresh size={16} stroke={1.5} /> <span className="small">{sync ? `${sync.step}${sync.total ? ` ${sync.done}/${sync.total}` : ''}` : 'Synchroniser'}</span>
        </button>
        <button className="kbd-hint" onClick={() => setPalette(true)}>ctrl+k  chercher</button>
      </nav>
      <main className="content">
        {key && key.state !== 'ok' && (
          <div className="banner no-print" style={{ marginBottom: 12 }}>
            <span>{{ absente: 'Aucune clé API Riot. Ajoute ta clé personnelle dans les réglages.', refusee: 'Clé API expirée ou refusée. Génère une nouvelle clé dans les réglages.', expiree: 'Clé de développement expirée (24 h). Génère une nouvelle clé dans les réglages.' }[key.state]}</span>
            <button className="btn" onClick={() => navigate('settings')}>Ouvrir les réglages</button>
          </div>
        )}
        <Screen params={route.params} champSel={champSel} openQuickError={() => setQuickError(true)} />
      </main>
      {palette && <Palette onClose={() => setPalette(false)} onAddError={() => { setPalette(false); setQuickError(true); }} />}
      {quickError && <QuickError onClose={() => setQuickError(false)} />}
      {toast && <div className={`toast ${toast.err ? 'err' : ''}`} role="status">{clean(toast.text)}</div>}
    </div>
  );
}
