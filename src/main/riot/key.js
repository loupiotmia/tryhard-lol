// Clé API Riot : chiffrée avec safeStorage, fichier local, jamais envoyée au renderer.

const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');

const file = () => path.join(app.getPath('userData'), 'riot-key.bin');
let cached;

function readKey() {
  if (cached !== undefined) return cached;
  try {
    cached = safeStorage.decryptString(fs.readFileSync(file()));
  } catch {
    cached = null;
  }
  return cached;
}

function saveKey(key) {
  const k = String(key ?? '').trim();
  if (!/^RGAPI-[0-9a-f-]{36}$/i.test(k)) throw new Error('Clé invalide. Copie la clé complète depuis le portail Riot (RGAPI-…).');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Chiffrement indisponible sur ce PC. Clé non enregistrée.');
  fs.writeFileSync(file(), safeStorage.encryptString(k));
  cached = k;
}

function clearKey() {
  fs.rmSync(file(), { force: true });
  cached = null;
}

module.exports = { readKey, saveKey, clearKey };
