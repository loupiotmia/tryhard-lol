// Export Excel mis en forme (ExcelJS) : un onglet par sujet.
// ExcelJS ne sait pas créer de graphiques natifs : la courbe de LP est insérée en image, les tendances en barres de données.

const ExcelJS = require('exceljs');
const { weekStart, slotStartMs, isoDate, mmss } = require('./core/time');

const C = { win: 'FFDCF5E6', loss: 'FFFBE0E0', header: 'FF16181C', headerText: 'FFFFFFFF', accent: 'FFF2B84B', muted: 'FF6B7280', lost: 'FFF26D6D', costly: 'FFF7C1C1', minor: 'FFEEF0F2' };
const SEV = { mineure: 'mineure', couteuse: 'coûteuse', a_perdu: 'a perdu la partie' };
const LEVEL = { non_acquis: 0, en_cours: 1, acquis: 2, automatique: 3 };
const SLOT_COLORS = { ranked: 'FFFCE9C2', entrainement: 'FFDDE7FB', review: 'FFE8DDFB', theorie: 'FFDDF3F0', scrim: 'FFFBDDEB', repos: 'FFEEF0F2', sport: 'FFE3F5DD', autre: 'FFF2F2F2' };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function header(ws, cols) {
  ws.columns = cols.map(([header, key, width, numFmt]) => ({ header, key, width, style: numFmt ? { numFmt } : {} }));
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: C.headerText } };
  row.fill = fill(C.header);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
}

const r1 = (v) => (v == null ? null : Math.round(v));

/** scope : { kind: 'all' | 'phase' | 'period', phaseId, from, to } */
async function buildWorkbook({ db, sv, scope = { kind: 'all' }, renderPng }) {
  const filter = scope.kind === 'phase' ? { phaseId: scope.phaseId } : scope.kind === 'period' ? { from: new Date(scope.from).getTime(), to: new Date(scope.to).getTime() + 86400000 } : {};
  const games = sv.loadGames({ ...filter, queues: null });
  const ids = new Set(games.map((g) => g.match_id));
  const errors = sv.loadErrors(ids);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'tryhard.app';
  wb.created = new Date();

  // ---- Tableau de bord
  const dash = sv.dashboard();
  const ws0 = wb.addWorksheet('Tableau de bord', { views: [{ showGridLines: false }] });
  ws0.columns = [{ width: 26 }, { width: 22 }, { width: 4 }, { width: 26 }, { width: 22 }];
  ws0.getCell('A1').value = 'tryhard.app — tableau de bord';
  ws0.getCell('A1').font = { size: 16, bold: true };
  ws0.getCell('A2').value = `Exporté le ${new Date().toLocaleString('fr-FR')} · portée : ${scope.kind === 'phase' ? 'phase' : scope.kind === 'period' ? `${scope.from} → ${scope.to}` : 'tout l\'historique'}`;
  ws0.getCell('A2').font = { color: { argb: C.muted } };
  const card = (cell, label, value, argb) => {
    const l = ws0.getCell(cell);
    l.value = label;
    l.font = { color: { argb: C.muted }, size: 9 };
    const v = ws0.getCell(cell.replace(/\d+/, (n) => String(Number(n) + 1)));
    v.value = value;
    v.font = { size: 14, bold: true };
    for (const c of [l, v]) { c.fill = fill(argb); c.border = { left: { style: 'thin', color: { argb: C.accent } } }; }
  };
  const ev = dash.phase;
  card('A4', 'Phase active', ev ? `${ev.phase.name} · ${ev.met}/${ev.total}` : 'aucune', 'FFFCF3DD');
  card('B4', 'Jours restants', ev?.daysLeft ?? '—', 'FFFCF3DD');
  card('D4', 'Rang soloQ', dash.rank.solo ? `${dash.rank.solo.text} ${dash.rank.solo.lp} LP` : '—', 'FFEEF0F2');
  card('E4', 'Rang flex', dash.rank.flex ? `${dash.rank.flex.text} ${dash.rank.flex.lp} LP` : '—', 'FFEEF0F2');
  card('A7', 'CS jungle 10\' (20 dern.)', r1(dash.jgCs10.value) ?? '—', 'FFDDF3F0');
  card('B7', 'KP avant 15\' (20 dern.)', dash.kp15.value == null ? '—' : `${Math.round(dash.kp15.value * 100)} %`, 'FFDDF3F0');
  card('D7', 'Erreurs actives', dash.errorsActive, C.costly);
  card('E7', 'Erreurs réglées', dash.errorsResolved, C.win);
  let row = 10;
  if (ev) {
    ws0.getCell(`A${row}`).value = 'Critères de la phase';
    ws0.getCell(`A${row++}`).font = { bold: true };
    for (const c of ev.criteria) {
      ws0.getCell(`A${row}`).value = c.met ? '✔' : '○';
      ws0.getCell(`A${row}`).font = { color: { argb: c.met ? 'FF1F9D57' : C.muted } };
      ws0.getCell(`B${row}`).value = c.label;
      ws0.getCell(`D${row++}`).value = [c.value, c.target].filter(Boolean).join(' / ');
    }
  }
  const curve = sv.lpCurve('solo', filter.from ?? 0);
  if (renderPng && curve.length > 1) {
    const png = await renderPng(lpSvg(curve), 640, 220);
    const id = wb.addImage({ buffer: png, extension: 'png' });
    ws0.getCell(`A${row + 1}`).value = 'Courbe de LP (soloQ)';
    ws0.getCell(`A${row + 1}`).font = { bold: true };
    ws0.addImage(id, { tl: { col: 0, row: row + 1 }, ext: { width: 640, height: 220 } });
  }

  // ---- Parties
  const ws1 = wb.addWorksheet('Parties');
  header(ws1, [['Date', 'date', 17, 'dd/mm/yyyy hh:mm'], ['File', 'queue', 8], ['Champion', 'champion', 12], ['Jungler adverse', 'opp', 14], ['Résultat', 'res', 9],
    ['Durée', 'dur', 8], ['KDA', 'kda', 9], ['CS jgl 10\'', 'cs10', 9], ['CS jgl 15\'', 'cs15', 9], ['Δ CS 10\'', 'dcs10', 9], ['Δ CS 15\'', 'dcs15', 9],
    ['Δ or 10\'', 'dg10', 9], ['Δ or 15\'', 'dg15', 9], ['Δ XP 15\'', 'dxp15', 9], ['KP <15\'', 'kp15', 8, '0%'], ['Morts <15\'', 'd15', 9], ['Vision/min', 'vpm', 9, '0.00'],
    ['Erreurs', 'err', 8], ['LP', 'lp', 7], ['Commentaire', 'comment', 40]]);
  const errCount = new Map();
  for (const e of errors) errCount.set(e.match_id, (errCount.get(e.match_id) ?? 0) + 1);
  for (const g of games) {
    const s = g.stats;
    const r = ws1.addRow({
      date: new Date(g.game_start_ms), queue: { 420: 'solo', 440: 'flex', 0: 'custom' }[g.queue_id] ?? g.queue_id, champion: g.champion, opp: g.opp_champion,
      res: g.remake ? 'remake' : g.win ? 'Victoire' : 'Défaite', dur: mmss(g.duration_s * 1000), kda: `${s.kills}/${s.deaths}/${s.assists}`,
      cs10: s.jgCs10, cs15: s.jgCs15, dcs10: s.jgCsDiff10, dcs15: s.jgCsDiff15, dg10: s.goldDiff10, dg15: s.goldDiff15, dxp15: s.xpDiff15,
      kp15: s.kp15, d15: s.deaths15, vpm: s.visionPerMin, err: errCount.get(g.match_id) ?? 0, lp: sv.lpForGame(g)?.delta ?? null, comment: g.comment,
    });
    if (!g.remake) r.fill = fill(g.win ? C.win : C.loss);
  }

  // ---- Erreurs + tableau croisé type × gravité
  const ws2 = wb.addWorksheet('Erreurs');
  header(ws2, [['Date', 'date', 12, 'dd/mm/yyyy'], ['Partie', 'game', 20], ['Moment', 't', 8], ['Axe', 'axis', 18], ['Sous-compétence', 'sub', 22], ['Type', 'type', 26], ['Gravité', 'sev', 16], ['Commentaire', 'comment', 60]]);
  const gById = new Map(games.map((g) => [g.match_id, g]));
  for (const e of errors) {
    const g = gById.get(e.match_id);
    const r = ws2.addRow({ date: new Date(g.game_start_ms), game: `${g.champion} > ${g.opp_champion ?? '?'}`, t: mmss(e.t_ms), axis: e.axis_name, sub: e.subskill_name, type: e.type_label, sev: SEV[e.severity], comment: e.comment });
    r.getCell('sev').fill = fill(e.severity === 'a_perdu' ? C.lost : e.severity === 'couteuse' ? C.costly : C.minor);
  }
  const types = [...new Set(errors.map((e) => e.type_label))].sort();
  const startCol = 10;
  ws2.getCell(1, startCol).value = 'Type × gravité';
  ['mineure', 'couteuse', 'a_perdu', 'total'].forEach((s, i) => { ws2.getCell(1, startCol + 1 + i).value = SEV[s] ?? 'total'; });
  ws2.getRow(1).font = { bold: true, color: { argb: C.headerText } };
  types.forEach((t, i) => {
    ws2.getCell(2 + i, startCol).value = t;
    const ofType = errors.filter((e) => e.type_label === t);
    ['mineure', 'couteuse', 'a_perdu'].forEach((s, j) => { ws2.getCell(2 + i, startCol + 1 + j).value = ofType.filter((e) => e.severity === s).length; });
    ws2.getCell(2 + i, startCol + 4).value = ofType.length;
  });
  ws2.getColumn(startCol).width = 28;

  // ---- Axes
  const ws3 = wb.addWorksheet('Axes');
  header(ws3, [['Axe', 'axis', 22], ['Sous-compétence', 'name', 30], ['Niveau', 'level', 14], ['Niveau (0–3)', 'n', 12], ['Maîtrisé quand…', 'def', 50], ['Erreurs (20 dern.)', 'e20', 16]]);
  const ax = sv.axesOverview();
  const axisName = new Map(ax.axes.map((a) => [a.id, a.name]));
  for (const s of ax.subskills) ws3.addRow({ axis: axisName.get(s.axis_id), name: s.name, level: s.level.replace('_', ' '), n: LEVEL[s.level], def: s.mastery_def, e20: s.errors20 });
  if (ax.subskills.length) ws3.addConditionalFormatting({ ref: `D2:D${ax.subskills.length + 1}`, rules: [{ type: 'colorScale', cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 3 }], color: [{ argb: 'FFF7C1C1' }, { argb: 'FF8FE0B0' }] }] });

  // ---- Matchups
  const ws4 = wb.addWorksheet('Matchups');
  header(ws4, [['Matchup', 'key', 24], ['Parties', 'games', 9], ['Winrate', 'wr', 9, '0%'], ['Δ or 15\' moyen', 'dg', 14], ['Δ CS 15\' moyen', 'dcs', 14], ['Erreur principale', 'top', 30], ['Plan de début', 'plan', 50]]);
  const mus = sv.matchupList(filter);
  for (const m of mus) ws4.addRow({ key: m.key.replace('>', ' > '), games: m.games, wr: m.winrate, dg: r1(m.goldDiff15), dcs: r1(m.jgCsDiff15), top: m.topErrors[0]?.label, plan: m.sheet?.early_plan });
  if (mus.length) ws4.addConditionalFormatting({ ref: `C2:C${mus.length + 1}`, rules: [{ type: 'colorScale', cfvo: [{ type: 'num', value: 0.3 }, { type: 'num', value: 0.5 }, { type: 'num', value: 0.7 }], color: [{ argb: 'FFF26D6D' }, { argb: 'FFFFFFFF' }, { argb: 'FF5FD38D' }] }] });

  // ---- Emploi du temps : prévu contre réel par semaine et par type
  const ws5 = wb.addWorksheet('Emploi du temps');
  header(ws5, [['Semaine', 'week', 12], ['Type', 'type', 14], ['Prévu (h)', 'planned', 10, '0.0'], ['Réel (h)', 'actual', 10, '0.0'], ['Respect', 'respect', 10, '0%']]);
  const first = games.length ? games[games.length - 1].game_start_ms : Date.now();
  for (let w = weekStart(filter.from ?? first); new Date(w).getTime() <= Math.min(filter.to ?? Date.now(), Date.now()); w = isoDate(new Date(slotStartMs(w, 7, 0)))) {
    const tpl = sv.activeTemplateId(w);
    const slots = tpl ? db.prepare('SELECT * FROM schedule_slot WHERE template_id = ?').all(tpl) : [];
    const st = sv.scheduleRange(slotStartMs(w, 0, 0), Math.min(slotStartMs(w, 7, 0), Date.now()));
    for (const type of [...new Set(slots.map((s) => s.type))]) {
      const planned = slots.filter((s) => s.type === type).reduce((a, s) => a + s.duration_min / 60, 0);
      const r = ws5.addRow({ week: w, type, planned, actual: st.hoursByType[type] ?? 0, respect: st.respectByType[type] ?? null });
      r.getCell('type').fill = fill(SLOT_COLORS[type] ?? SLOT_COLORS.autre);
    }
  }

  // ---- Phases
  const ws6 = wb.addWorksheet('Phases');
  header(ws6, [['Phase', 'name', 28], ['Statut', 'status', 12], ['Début', 'start', 12], ['Cible', 'target', 12], ['Fin', 'end', 12], ['Critères', 'crit', 10], ['Progression', 'pct', 14, '0%'], ['Détail des critères', 'detail', 70]]);
  const phases = db.prepare('SELECT * FROM phase ORDER BY sort, id').all();
  for (const p of phases) {
    const e = sv.evaluatePhase(p.id);
    ws6.addRow({ name: p.name, status: p.status.replace('_', ' '), start: p.start_date, target: p.target_date, end: p.end_date, crit: `${e.met}/${e.total}`, pct: e.total ? e.met / e.total : 0, detail: e.criteria.map((c) => `${c.met ? '✔' : '○'} ${c.label}`).join(' · ') });
  }
  if (phases.length) ws6.addConditionalFormatting({ ref: `G2:G${phases.length + 1}`, rules: [{ type: 'dataBar', cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }], color: { argb: C.accent }, gradient: false }] });

  return wb;
}

/** Courbe de LP en SVG (rendue en PNG par une fenêtre cachée). */
function lpSvg(points, w = 640, h = 220) {
  const pad = 30;
  const xs = points.map((p) => p.at);
  const ys = points.map((p) => p.value);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys) - 20, Math.max(...ys) + 20];
  const X = (x) => pad + ((x - x0) / (x1 - x0 || 1)) * (w - 2 * pad);
  const Y = (y) => h - pad - ((y - y0) / (y1 - y0 || 1)) * (h - 2 * pad);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.at).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" style="background:#fff;font-family:monospace">
    <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="#e4e6ea"/>
    <path d="${d}" fill="none" stroke="#3aaba0" stroke-width="2"/>
    <text x="${pad}" y="18" font-size="11" fill="#6b7280">${points[0].text} → ${last.text}</text>
  </svg>`;
}

module.exports = { buildWorkbook, lpSvg };
