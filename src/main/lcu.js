// Client LoL local (LCU). Non documenté par Riot : tout peut casser à une mise à jour du client,
// donc chaque appel tolère l'absence du client et renvoie null au lieu de planter.

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { execFile } = require('node:child_process');

const DEFAULT_DIRS = ['C:\\Riot Games\\League of Legends', 'D:\\Riot Games\\League of Legends'];

/** Port et mot de passe : lockfile du dossier d'installation, sinon ligne de commande du processus LeagueClientUx. */
async function credentials(installDir) {
  for (const dir of [installDir, ...DEFAULT_DIRS].filter(Boolean)) {
    try {
      const [, , port, password, protocol] = fs.readFileSync(path.join(dir, 'lockfile'), 'utf8').split(':');
      return { port, password, protocol };
    } catch { /* essai suivant */ }
  }
  const cmd = await new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', "(Get-CimInstance Win32_Process -Filter \"name='LeagueClientUx.exe'\").CommandLine"], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? '' : out));
  });
  const port = cmd.match(/--app-port=(\d+)/)?.[1];
  const password = cmd.match(/--remoting-auth-token=([\w-]+)/)?.[1];
  return port && password ? { port, password, protocol: 'https' } : null;
}

function createLcu(getInstallDir) {
  let creds = null;

  function request(method, url, body) {
    return new Promise((resolve, reject) => {
      const req = https.request({
        host: '127.0.0.1', port: creds.port, path: url, method,
        // Certificat auto-signé du client, uniquement sur 127.0.0.1.
        rejectUnauthorized: false,
        headers: { Authorization: 'Basic ' + Buffer.from(`riot:${creds.password}`).toString('base64'), 'Content-Type': 'application/json', Accept: 'application/json' },
        timeout: 5000,
      }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(Object.assign(new Error(`LCU ${res.statusCode}`), { status: res.statusCode }));
          try { resolve(data ? JSON.parse(data) : null); } catch { resolve(data); }
        });
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('LCU timeout')));
      if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });
  }

  async function call(method, url, body) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!creds) creds = await credentials(getInstallDir());
      if (!creds) return null;
      try {
        return await request(method, url, body);
      } catch (e) {
        if (e.status) throw e;
        creds = null; // client fermé ou redémarré : on relit les identifiants une fois
      }
    }
    return null;
  }

  return {
    async status() {
      const phase = await call('GET', '/lol-gameflow/v1/gameflow-phase').catch(() => null);
      return { connected: phase != null, phase };
    },
    /** Sélection des champions : mon champion et les champions adverses visibles. */
    async champSelect() {
      const s = await call('GET', '/lol-champ-select/v1/session').catch(() => null);
      if (!s) return null;
      const me = s.myTeam?.find((p) => p.cellId === s.localPlayerCellId);
      return {
        myChampionId: me?.championId || me?.championPickIntent || null,
        myPosition: me?.assignedPosition || null,
        enemies: (s.theirTeam ?? []).map((p) => ({ championId: p.championId || null, spells: [p.spell1Id, p.spell2Id] })).filter((p) => p.championId),
      };
    },
    /** gameId = partie numérique de l'ID Match-V5 (EUW1_123 → 123). */
    async downloadReplay(gameId) {
      return call('POST', `/lol-replays/v1/rofls/${gameId}/download`, { componentType: 'replay-button_match-history' });
    },
    async replayState(gameId) {
      return (await call('GET', `/lol-replays/v1/metadata/${gameId}`).catch(() => null))?.state ?? null;
    },
    async watchReplay(gameId) {
      return call('POST', `/lol-replays/v1/rofls/${gameId}/watch`, { componentType: 'replay-button_match-history' });
    },
    /** Partie en cours ou terminée : gameData.isCustomGame, queue… */
    async session() {
      return call('GET', '/lol-gameflow/v1/session').catch(() => null);
    },
    /** Écran de fin de partie : équipes, champions, gagnant. */
    async endOfGame() {
      return call('GET', '/lol-end-of-game/v1/eog-stats-block').catch(() => null);
    },
    /** Mon compte côté client (son puuid diffère de celui de l'API Riot). */
    async currentSummoner() {
      return call('GET', '/lol-summoner/v1/current-summoner').catch(() => null);
    },
    /** Historique du client (~20 dernières parties, personnalisées comprises), résumés. */
    async matchHistory() {
      return (await call('GET', '/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=20').catch(() => null))?.games?.games ?? null;
    },
    async game(gameId) {
      return call('GET', `/lol-match-history/v1/games/${Number(gameId)}`).catch(() => null);
    },
    async gameTimeline(gameId) {
      return call('GET', `/lol-match-history/v1/game-timelines/${Number(gameId)}`).catch(() => null);
    },
    async patch() {
      return (await call('GET', '/lol-patch/v1/game-version').catch(() => null)) ?? null;
    },
  };
}

module.exports = { createLcu };
