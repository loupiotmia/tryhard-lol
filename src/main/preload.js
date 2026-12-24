// Pont renderer ↔ main. Le renderer n'a accès qu'à ces fonctions, jamais à Node ni à la clé API.

const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);
const EVENTS = ['sync:progress', 'sync:done', 'key:status', 'champselect', 'video:job', 'scrim:imported'];

contextBridge.exposeInMainWorld('api', {
  crud: {
    list: call('crud:list'), get: call('crud:get'), insert: call('crud:insert'),
    update: call('crud:update'), remove: call('crud:remove'), reorder: call('crud:reorder'),
  },
  sv: (name, ...args) => ipcRenderer.invoke('sv', name, ...args),
  pool: { setStatus: call('pool:setStatus') },
  phase: { activate: call('phase:activate'), close: call('phase:close') },
  settings: { get: call('settings:get'), all: call('settings:all'), set: call('settings:set') },
  profile: { get: call('profile:get'), save: call('profile:save') },
  onboarding: { defaults: call('onboarding:defaults'), apply: call('onboarding:apply') },
  key: { status: call('key:status'), set: call('key:set'), clear: call('key:clear') },
  riot: { sync: call('riot:sync'), rederive: call('riot:rederive'), refreshPlayer: call('riot:refreshPlayer'), syncRef: call('riot:syncRef'), syncSeason: call('riot:syncSeason') },
  session: { start: call('session:start'), end: call('session:end') },
  lcu: { status: call('lcu:status'), patch: call('lcu:patch') },
  replay: { download: call('replay:download'), state: call('replay:state'), watch: call('replay:watch') },
  video: { chooseFolder: call('video:chooseFolder'), scan: call('video:scan'), list: call('video:list'), cleanup: call('video:cleanup'), trash: call('video:trash'), link: call('video:link'), jobs: call('video:jobs'), retry: call('video:retry') },
  exportTo: { excel: call('export:excel'), pdf: call('export:pdf'), png: call('export:png') },
  data: { backup: call('data:backup'), exportAll: call('data:export'), importAll: call('data:import'), openFolder: call('data:openFolder') },
  suggestion: { decide: call('suggestion:decide') },
  clips: { list: call('clips:list'), export: call('clips:export') },
  cv: { exportClips: call('cv:exportClips') },
  ddragon: { champions: call('ddragon:champions'), names: call('ddragon:names'), refresh: call('ddragon:refresh') },
  app: { openExternal: call('app:openExternal'), openPath: call('app:openPath'), focus: call('app:focus') },
  on(channel, fn) {
    if (!EVENTS.includes(channel)) throw new Error(`Évènement inconnu : ${channel}`);
    const listener = (_e, data) => fn(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});
