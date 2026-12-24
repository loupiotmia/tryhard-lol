// Réglages : profil, clé API, synchronisation, seuils, dossiers, thème, sauvegardes et transfert de données.

import { useState } from 'react';
import { Page, Panel, Form } from '../components/ui.jsx';
import { useLoad, useAction } from '../lib/store.jsx';
import { dateTime, SERVERS } from '../lib/format.js';

export default function Settings() {
  const act = useAction();
  const { data, reload } = useLoad(async () => ({ profile: await window.api.profile.get(), key: await window.api.key.status(), s: await window.api.settings.all() }), []);
  const [profile, setProfile] = useState(null);
  const [key, setKey] = useState({ value: '', kind: 'personnelle' });
  if (!data) return null;
  const p = profile ?? data.profile ?? {};
  const s = data.s;
  const set = (k, v) => act(() => window.api.settings.set(k, v), 'Réglage enregistré');
  const k = data.key;
  const keyText = { ok: 'valide', absente: 'absente', refusee: 'expirée ou refusée', expiree: 'expirée (24 h)' }[k.state];
  const numSetting = (label, name, def, hint) => (
    <div className="row"><span className="grow">{label}{hint && <span className="muted small"> — {hint}</span>}</span>
      <input className="input mono" style={{ width: 90 }} type="number" defaultValue={s[name] ?? def} onBlur={(e) => e.target.value !== String(s[name] ?? def) && set(name, Number(e.target.value))} /></div>
  );

  return (
    <Page tech="reglages" title="Réglages">
      <div className="panels">
        <Panel title="Profil" actions={<button className="btn" disabled={!profile} onClick={async () => { await act(() => window.api.profile.save(p), 'Profil enregistré'); setProfile(null); reload(); }}>Enregistrer</button>}>
          <Form value={p} onChange={setProfile} fields={[
            { key: 'game_name', label: 'Riot ID (nom)', mono: true }, { key: 'tag_line', label: 'Tag', mono: true },
            { key: 'region', label: 'Serveur', type: 'select', allowEmpty: false, options: SERVERS.map((r) => [r, r]) },
            { key: 'role_main', label: 'Rôle principal' }, { key: 'role_secondary', label: 'Rôle secondaire' },
            { key: 'start_rank', label: 'Rang de départ', mono: true }, { key: 'peak_rank', label: 'Peak', mono: true },
            { key: 'context', label: 'Contexte', type: 'textarea' },
          ]} />
          <div className="tech" style={{ marginTop: 8 }}>région · {p.region ?? 'EUW'} · {p.puuid ? 'compte trouvé' : 'compte pas encore résolu'}</div>
        </Panel>

        <Panel title="Clé API Riot" info={keyText} actions={k.state !== 'absente' && <button className="btn ghost danger" onClick={() => window.confirm('Supprimer la clé enregistrée ?') && act(() => window.api.key.clear(), 'Clé supprimée')}>Supprimer</button>}>
          <div className="stack">
            <div className="kv">
              <span className="label">Statut</span><span className={k.state === 'ok' ? 'win' : 'loss'}>{keyText}</span>
              <span className="label">Type</span><span>{k.kind ?? '—'}</span>
              <span className="label">Saisie le</span><span className="mono">{k.enteredAt ? dateTime(k.enteredAt) : '—'}</span>
              <span className="label">Expire le</span><span className="mono">{k.expiresAt ? dateTime(k.expiresAt) : k.kind === 'personnelle' ? 'pas d\'expiration' : '—'}</span>
            </div>
            <div className="secondary small">La clé est chiffrée sur ce PC et ne quitte jamais le processus principal. Clé personnelle : 20 requêtes/s et 100 toutes les 2 min. Ne la partage avec personne.</div>
            <div className="hstack" style={{ flexWrap: 'nowrap' }}>
              <input className="input mono" type="password" placeholder="RGAPI-…" value={key.value} onChange={(e) => setKey({ ...key, value: e.target.value })} autoComplete="off" />
              <select className="input" style={{ width: 140 }} value={key.kind} onChange={(e) => setKey({ ...key, kind: e.target.value })}><option value="personnelle">personnelle</option><option value="dev">développement (24 h)</option></select>
              <button className="btn primary" disabled={!key.value} onClick={async () => { const r = await act(() => window.api.key.set(key.value, key.kind === 'dev' ? 'dev' : 'personnelle'), 'Clé enregistrée'); if (r) { setKey({ value: '', kind: key.kind }); act(() => window.api.riot.sync()); } }}>Enregistrer la clé</button>
            </div>
            <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => window.api.app.openExternal('https://developer.riotgames.com/')}>Ouvrir le portail Riot</button>
          </div>
        </Panel>

        <Panel title="Synchronisation et calculs">
          <div className="rows">
            {numSetting('Synchro toutes les … minutes', 'sync_interval_min', 5, 'appliqué au prochain lancement')}
            {numSetting('Rattrapage initial : parties', 'backfill_count', 50, '≈ 2 requêtes par partie')}
            <div className="row"><span className="grow">Files analysées dans les stats</span>
              <select className="input" style={{ width: 160 }} value={JSON.stringify(s.stat_queues ?? [420])} onChange={(e) => set('stat_queues', JSON.parse(e.target.value))}>
                <option value="[420,440]">soloQ + flex</option><option value="[420]">soloQ</option><option value="[440]">flex</option>
              </select></div>
            {numSetting('Erreur « réglée » après … parties sans', 'resolved_threshold', 10)}
            {numSetting('Seuil CS du premier full clear', 'full_clear_cs', 24, 'estimation')}
            {numSetting('Durée de vie d\'un replay (jours)', 'replay_days', 7)}
            <div className="row"><span className="grow">Recalculer toutes les stats depuis les parties en cache</span><button className="btn" onClick={() => act(() => window.api.riot.rederive(), 'Stats recalculées')}>Recalculer</button></div>
          </div>
        </Panel>

        <Panel title="Dossiers et affichage">
          <div className="rows">
            <div className="row"><span className="grow">Dossier OBS <span className="muted small">— facultatif : ouvre ce dossier quand tu relies une vidéo</span> <span className="mono small muted">{s.video_folder ?? '—'}</span></span><button className="btn" onClick={() => act(() => window.api.video.chooseFolder(), 'Dossier enregistré')}>Choisir</button></div>
            <label className="row click"><span className="grow">Supprimer l'enregistrement original après compression<span className="muted small"> — définitif, seule la copie 720p est gardée</span></span>
              <input type="checkbox" defaultChecked={s.video_delete_original === true} onChange={(e) => set('video_delete_original', e.target.checked)} /></label>
            {numSetting('Vidéos gardées … jours après la partie', 'video_cleanup_days', 7, '×1,5 si la partie a une erreur')}
            <div className="row"><span className="grow">Dossier d'installation de LoL <span className="muted small">— vide = détection auto</span></span>
              <input className="input mono" style={{ width: 260 }} defaultValue={s.lol_install_dir ?? ''} placeholder="C:\Riot Games\League of Legends" onBlur={(e) => e.target.value !== (s.lol_install_dir ?? '') && set('lol_install_dir', e.target.value || null)} /></div>
            <div className="row"><span className="grow">Noms et icônes des champions, objets, runes et sorts<span className="muted small"> — téléchargés une fois</span></span>
              <button className="btn" onClick={() => act(() => window.api.ddragon.refresh(), 'Données Data Dragon à jour')}>Actualiser</button></div>
            <div className="row"><span className="grow">Thème</span>
              <select className="input" style={{ width: 160 }} value={s.theme ?? 'dark'} onChange={(e) => set('theme', e.target.value)}><option value="dark">sombre</option><option value="light">clair</option><option value="system">comme Windows</option></select></div>
          </div>
        </Panel>

        <Panel title="Sauvegardes et transfert" info="copie datée au lancement">
          <div className="rows">
            {numSetting('Sauvegardes gardées', 'backup_keep', 14)}
            <div className="row"><span className="grow">Sauvegarder maintenant</span><button className="btn" onClick={() => act(() => window.api.data.backup(), 'Sauvegarde créée')}>Sauvegarder</button></div>
            <div className="row"><span className="grow">Ouvrir le dossier des données</span><button className="btn" onClick={() => window.api.data.openFolder()}>Ouvrir</button></div>
            <div className="row"><span className="grow">Exporter toutes les données (pour changer de PC)<span className="muted small"> — la clé API n'est pas incluse</span></span><button className="btn" onClick={() => act(() => window.api.data.exportAll(), 'Données exportées')}>Exporter</button></div>
            <div className="row"><span className="grow">Importer des données<span className="muted small"> — remplace la base actuelle, sauvegardée avant</span></span>
              <button className="btn danger" onClick={() => window.confirm('Remplacer toutes les données actuelles par celles du fichier ? Une sauvegarde est faite avant, puis l\'app redémarre.') && act(() => window.api.data.importAll())}>Importer</button></div>
          </div>
        </Panel>
      </div>
      <p className="muted small">tryhard.app n'est pas approuvée par Riot Games et ne reflète pas les opinions de Riot Games ni de quiconque participant officiellement à la production ou à la gestion des propriétés de Riot Games. Riot Games et toutes les propriétés associées sont des marques commerciales ou des marques déposées de Riot Games, Inc.</p>
    </Page>
  );
}
