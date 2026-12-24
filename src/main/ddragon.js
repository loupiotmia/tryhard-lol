// Données statiques Data Dragon (CDN Riot, hors limites de l'API) : champions, objets, sorts, runes, icônes et carte.
// Téléchargées une seule fois puis gardées dans userData ; « Actualiser » dans les réglages vide le cache.

const fs = require('node:fs');
const path = require('node:path');

const CDN = 'https://ddragon.leagueoflegends.com';
const EMPTY = { version: null, champions: { byKey: {}, byId: {} }, items: {}, spells: {}, runes: {} };

function createDdragon(cacheDir) {
  const file = (n) => path.join(cacheDir, n);
  let data = null;
  let loading = null;

  const json = async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Data Dragon ${r.status}`);
    return r.json();
  };

  async function download() {
    const v = (await json(`${CDN}/api/versions.json`))[0];
    const base = `${CDN}/cdn/${v}/data/fr_FR`;
    const [champs, items, spells, runes] = await Promise.all(['champion', 'item', 'summoner', 'runesReforged'].map((n) => json(`${base}/${n}.json`)));
    const out = { version: v, champions: { byKey: {}, byId: {} }, items: {}, spells: {}, runes: {} };
    for (const c of Object.values(champs.data)) {
      out.champions.byKey[c.key] = { id: c.id, name: c.name, tags: c.tags };
      out.champions.byId[c.id] = c.name;
    }
    for (const [id, it] of Object.entries(items.data)) out.items[id] = { name: it.name };
    for (const s of Object.values(spells.data)) out.spells[s.key] = { name: s.name, img: s.id };
    for (const style of runes) {
      out.runes[style.id] = { name: style.name, icon: style.icon };
      for (const slot of style.slots) for (const r of slot.runes) out.runes[r.id] = { name: r.name, icon: r.icon };
    }
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(file('static.json'), JSON.stringify(out));
    return out;
  }

  /** Tout le statique ; téléchargé au premier appel seulement. Hors ligne et sans cache : listes vides. */
  async function load() {
    if (data) return data;
    loading ??= (async () => {
      try { data = JSON.parse(fs.readFileSync(file('static.json'), 'utf8')); } catch {
        try { data = await download(); } catch { return EMPTY; } // pas mis en mémoire : nouvel essai au prochain appel
      }
      return data;
    })().finally(() => { loading = null; });
    return loading;
  }

  async function champions() {
    return (await load()).champions;
  }

  /** Noms pour l'affichage (sans les champions, déjà envoyés à part). */
  async function names() {
    const d = await load();
    return { version: d.version, items: d.items, spells: d.spells, runes: d.runes };
  }

  /** Télécharge un fichier une fois et renvoie son chemin local, ou null. */
  async function cached(name, url) {
    const f = file(name);
    if (fs.existsSync(f)) return f;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
      return f;
    } catch {
      return null;
    }
  }

  async function mapImage() {
    const d = await load();
    return d.version ? cached('map11.png', `${CDN}/cdn/${d.version}/img/map/map11.png`) : null;
  }

  /** Icône d'un champion (identifiant Riot), objet, sort (clé numérique) ou rune ; chemin local ou null. */
  async function icon(kind, id) {
    const d = await load();
    if (!d.version) return null;
    if (kind === 'champion') return /^[A-Za-z]+$/.test(String(id)) && d.champions.byId[id] ? cached(`icons/champion-${id}.png`, `${CDN}/cdn/${d.version}/img/champion/${id}.png`) : null;
    if (!/^\d+$/.test(String(id))) return null;
    if (kind === 'item' && d.items[id]) return cached(`icons/item-${id}.png`, `${CDN}/cdn/${d.version}/img/item/${id}.png`);
    if (kind === 'spell' && d.spells[id]) return cached(`icons/spell-${id}.png`, `${CDN}/cdn/${d.version}/img/spell/${d.spells[id].img}.png`);
    if (kind === 'rune' && d.runes[id]) return cached(`icons/rune-${id}.png`, `${CDN}/cdn/img/${d.runes[id].icon}`);
    return null;
  }

  /** Vide le cache et retélécharge (bouton des réglages). */
  async function refresh() {
    fs.rmSync(cacheDir, { recursive: true, force: true });
    data = null;
    const d = await download();
    data = d;
    return d.version;
  }

  return { champions, names, mapImage, icon, refresh };
}

module.exports = { createDdragon };
