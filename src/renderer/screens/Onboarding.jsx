// Assistant de démarrage : tout saisir d'un coup (texte libre ligne par ligne), pré-rempli avec le plan.

import { useEffect, useState } from 'react';
import { Form, Panel } from '../components/ui.jsx';
import { useAction } from '../lib/store.jsx';
import { DAYS, CHAMP_STATUS, SLOT_TYPES, SERVERS, resolveChamp } from '../lib/format.js';

const STEPS = ['Profil', 'Clé API', 'Champions', 'Axes', 'Erreurs', 'Phases', 'Emploi du temps', 'Vidéos'];
const STATUS_BY_LABEL = Object.fromEntries(Object.entries(CHAMP_STATUS).map(([k, l]) => [l, k]));

// ---- texte ↔ données
const champsToText = (cs) => cs.map((c) => `${c.name} - ${CHAMP_STATUS[c.status]}`).join('\n');
const textToChamps = (t) => t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const [name, st = 'en apprentissage'] = l.split(/\s+-\s+/);
  const s = st.trim().toLowerCase();
  return { name: resolveChamp(name), status: STATUS_BY_LABEL[s] ?? (CHAMP_STATUS[s] ? s : 'apprentissage') };
});
const axesToText = (axes) => axes.map((a) => [a.name, ...a.subskills.map(([n, d]) => `  - ${n}${d ? ` | ${d}` : ''}`)].join('\n')).join('\n');
function textToAxes(t) {
  const out = [];
  for (const raw of t.split('\n')) {
    if (!raw.trim()) continue;
    const sub = raw.match(/^\s*-\s*(.+)$/);
    if (sub && out.length) {
      const [n, d] = sub[1].split('|').map((x) => x.trim());
      out.at(-1).subskills.push([n, d ?? '']);
    } else if (!sub) out.push({ name: raw.trim(), subskills: [] });
  }
  return out;
}
const errorsToText = (es) => es.map((e) => e.join(' | ')).join('\n');
const textToErrors = (t) => t.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p.length >= 3 && p[0] && p[1]);
const slotsToText = (slots) => slots.map(([d, h, dur, type, target, label]) => `${DAYS[d]} ${h} ${dur} ${type}${target ? ` x${target}` : ''}${label ? ` ${label}` : ''}`).join('\n');
function textToSlots(t) {
  return t.split('\n').map((l) => l.trim().match(/^(\w{3})\w*\s+(\d{1,2}:\d{2})\s+(\d+)\s+(\w+)(?:\s+x(\d+))?\s*(.*)$/)).filter(Boolean)
    .map(([, d, h, dur, type, target, label]) => [DAYS.indexOf(d.toLowerCase()), h, Number(dur), type, target ? Number(target) : null, label])
    .filter(([d, , , type]) => d >= 0 && SLOT_TYPES[type]);
}
const phasesToText = (ps) => ps.map((p) => [`${p.name} | ${p.objective ?? ''}`, ...p.criteria.map((c) => `  - ${c.label}${c.kind !== 'manuel' ? ' [auto]' : ''}`)].join('\n')).join('\n');
/** Les critères marqués [auto] reprennent leur vérification d'origine ; les autres deviennent des critères à cocher. */
function textToPhases(t, defaults) {
  const autos = defaults.flatMap((p) => p.criteria).filter((c) => c.kind !== 'manuel');
  const out = [];
  for (const raw of t.split('\n')) {
    if (!raw.trim()) continue;
    const c = raw.match(/^\s*-\s*(.+)$/);
    if (c && out.length) {
      const label = c[1].replace(/\s*\[auto\]\s*$/, '').trim();
      out.at(-1).criteria.push(autos.find((a) => a.label === label) ?? { label, kind: 'manuel', params: {} });
    } else if (!c) {
      const [name, objective] = raw.split('|').map((x) => x.trim());
      out.push({ name, objective, criteria: [] });
    }
  }
  return out;
}

export default function Onboarding({ onDone }) {
  const act = useAction();
  const [d, setD] = useState(null);
  const [step, setStep] = useState(0);
  const [txt, setTxt] = useState({});
  const [key, setKey] = useState('');
  const [delOriginal, setDelOriginal] = useState(false);
  const [kind, setKind] = useState('personnelle');
  useEffect(() => {
    window.api.onboarding.defaults().then((x) => {
      setD(x);
      setTxt({ champions: champsToText(x.champions), axes: axesToText(x.axes), errors: errorsToText(x.errorTypes), phases: phasesToText(x.phases), slots: slotsToText(x.template.slots) });
    });
  }, []);
  if (!d) return null;
  const area = (k, help, rows = 14) => (
    <div className="stack">
      <div className="secondary small">{help}</div>
      <textarea className="input mono" rows={rows} value={txt[k]} onChange={(e) => setTxt({ ...txt, [k]: e.target.value })} style={{ fontSize: 12 }} />
    </div>
  );
  const finish = async () => {
    const payload = {
      profile: d.profile, champions: textToChamps(txt.champions), axes: textToAxes(txt.axes), errorTypes: textToErrors(txt.errors),
      phases: textToPhases(txt.phases, d.phases), template: { name: d.template.name, slots: textToSlots(txt.slots) },
    };
    const ok = await act(() => window.api.onboarding.apply(payload), 'Tout est en place');
    if (!ok) return;
    await act(() => window.api.settings.set('video_delete_original', delOriginal));
    if (key.trim()) await act(() => window.api.key.set(key.trim(), kind));
    await window.api.riot.sync().catch(() => {});
    onDone();
  };
  const counts = { 2: textToChamps(txt.champions).length, 3: textToAxes(txt.axes).length, 4: textToErrors(txt.errors).length, 5: textToPhases(txt.phases, d.phases).length, 6: textToSlots(txt.slots).length };

  return (
    <div className="content" style={{ height: '100%' }}>
      <div className="page" style={{ maxWidth: 820 }}>
        <div className="page-header">
          <div><div className="tech">assistant_de_demarrage · {step + 1}/{STEPS.length}</div><h1>{STEPS[step]}</h1></div>
          <div className="logo" style={{ padding: 0 }}><b>tryhard</b><span>.app</span></div>
        </div>
        <div className="hstack">{STEPS.map((s, i) => <button key={s} className={`tab ${i === step ? 'active' : ''}`} onClick={() => setStep(i)}>{s}{counts[i] != null ? <span className="mono muted"> {counts[i]}</span> : null}</button>)}</div>
        <Panel>
          {step === 0 && <Form value={d.profile} onChange={(p) => setD({ ...d, profile: p })} fields={[
            { key: 'game_name', label: 'Riot ID (nom)', mono: true }, { key: 'tag_line', label: 'Tag', mono: true },
            { key: 'region', label: 'Serveur', type: 'select', allowEmpty: false, options: SERVERS.map((r) => [r, r]) },
            { key: 'role_main', label: 'Rôle principal' }, { key: 'role_secondary', label: 'Rôle secondaire' },
            { key: 'start_rank', label: 'Rang de départ', mono: true }, { key: 'peak_rank', label: 'Peak', mono: true },
            { key: 'context', label: 'Contexte', type: 'textarea' },
          ]} />}
          {step === 2 && area('champions', `Un champion par ligne : « Nom - statut ». Statuts : ${Object.values(CHAMP_STATUS).join(', ')}. Nom sans apostrophe (Belveth, Khazix).`, 10)}
          {step === 3 && area('axes', 'Un axe par ligne. Ses sous-compétences dessous, commençant par « - », avec la définition de « maîtrisé » après « | ».', 20)}
          {step === 4 && area('errors', 'Catalogue d\'erreurs : « CODE | libellé | axe | sous-compétence ». Le code sert dans l\'export IA. Le nom de l\'axe doit correspondre exactement.', 12)}
          {step === 5 && area('phases', 'Une phase par ligne : « nom | objectif ». Critères dessous avec « - ». [auto] = vérifié par l\'app ; sans [auto] = à cocher. La première phase devient active.', 12)}
          {step === 6 && area('slots', `Un créneau par ligne : « jour HH:MM durée type [xN parties] [libellé] ». Types : ${Object.keys(SLOT_TYPES).join(', ')}.`, 12)}
          {step === 1 && (
            <div className="stack">
              <div className="secondary">L'app lit tes parties avec ta propre clé Riot, gratuite. Elle est chiffrée sur ce PC : ne la donne à personne. Tu peux passer cette étape et l'ajouter plus tard dans les réglages.</div>
              <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
                <li>Ouvre le portail Riot avec le bouton ci-dessous et connecte-toi avec ton compte Riot.</li>
                <li><b>Pour essayer tout de suite :</b> sur la page d'accueil du portail, copie la « Development API Key ». Choisis « développement (24 h) » ici. Elle s'arrête au bout de 24 h, il faut alors en régénérer une.</li>
                <li><b>Pour l'utiliser au quotidien :</b> clique sur « Register Product », choisis « Personal API Key » et décris l'usage en anglais, par exemple : « Personal desktop app to review my own League of Legends games ». Une fois la clé accordée, colle-la ici en « personnelle » : elle n'expire pas.</li>
                <li>Colle la clé (elle commence par <span className="mono">RGAPI-</span>).</li>
              </ol>
              <select className="input" style={{ width: 200 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type de clé"><option value="personnelle">personnelle</option><option value="dev">développement (24 h)</option></select>
              <input className="input mono" type="password" placeholder="RGAPI-…" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
              <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => window.api.app.openExternal('https://developer.riotgames.com/')}>Ouvrir le portail Riot</button>
            </div>
          )}
          {step === 7 && (
            <div className="stack">
              <div className="secondary">Si tu enregistres tes parties avec OBS, l'app en fait une copie compressée en 720p, beaucoup plus légère, pour la review. Que faire de l'enregistrement original ensuite ?</div>
              <label className="hstack click"><input type="radio" name="original" checked={!delOriginal} onChange={() => setDelOriginal(false)} /><span><b>Garder l'original</b> <span className="secondary">— la vidéo prend plus de place sur le disque</span></span></label>
              <label className="hstack click"><input type="radio" name="original" checked={delOriginal} onChange={() => setDelOriginal(true)} /><span><b>Supprimer l'original</b> <span className="secondary">— définitif, seulement après vérification de la copie</span></span></label>
              <div className="secondary small">Tu n'enregistres pas tes parties ? Laisse tel quel. Le choix se change dans les réglages.</div>
            </div>
          )}
        </Panel>
        <div className="between">
          <button className="btn ghost" disabled={!step} onClick={() => setStep(step - 1)}>← Précédent</button>
          {step < STEPS.length - 1
            ? <button className="btn" onClick={() => setStep(step + 1)}>Suivant →</button>
            : <button className="btn primary" disabled={!d.profile.game_name || !d.profile.tag_line} title={!d.profile.game_name || !d.profile.tag_line ? 'Remplis ton Riot ID à l’étape Profil' : undefined} onClick={finish}>Tout enregistrer et démarrer</button>}
        </div>
      </div>
    </div>
  );
}
