// Contenu pré-rempli de l'assistant de démarrage : exemples génériques pour un jungler.
// Tout est modifiable dans l'assistant avant d'être enregistré.

const DEFAULTS = {
  profile: {
    game_name: '', tag_line: '', region: 'EUW', role_main: 'jungle', role_secondary: '',
    start_rank: '', peak_rank: '', context: '',
  },
  champions: [],
  axes: [
    { name: 'Clear et pathing', subskills: [
      ['Full clear optimisé', 'Full clear sans perte de temps ni de PV inutile, chrono stable d\'une partie à l\'autre'],
      ['Choix du côté de départ', 'Le côté de départ suit toujours un plan : lane à ganker, invade, objectif'],
      ['Reset de camps', 'Aucun camp ne reste en vie plus de 30 s quand je n\'ai rien de mieux à faire'],
      ['Timing des retours à la base', 'Je reviens toujours de la base avec l\'objo suivant déjà prêt'],
    ] },
    { name: 'Tracking du jungler adverse', subskills: [
      ['Deviner son départ', 'Je sais de quel côté il a commencé avant 2:00'],
      ['Position à 3:15', 'Je sais où il est à la fin de son premier clear'],
      ['Timers de ses camps', 'Je connais l\'état de sa jungle à chaque retour'],
    ] },
    { name: 'Ganks et contre-ganks', subskills: [
      ['Choix de la lane', 'Je gank une lane prête (poussée, sorts, contrôle)'],
      ['Angle et timing', 'J\'arrive par un angle non balisé au bon état de la vague'],
      ['Contre-gank', 'Je suis du bon côté quand le jungler adverse gank'],
    ] },
    { name: 'Contrôle des objectifs', subskills: [
      ['Préparer 1 min avant', 'Vision et vagues prêtes une minute avant chaque objectif'],
      ['Info sur le jungler adverse', 'Je ne lance jamais un objectif sans savoir où est le jungler adverse'],
      ['Châtiment', 'Je ne perds pas un objectif contestable au Châtiment'],
    ] },
    { name: 'Vision', subskills: [
      ['Balise avant d\'avancer', 'Je n\'entre jamais dans une zone sombre sans info'],
      ['Balayage avant objectif', 'Rivière nettoyée avant chaque objectif'],
    ] },
    { name: 'Macro', subskills: [
      ['Plan de jeu selon la compo', 'Je sais dès le chargement quel côté jouer et pourquoi'],
      ['Convertir une avance', 'Chaque kill se transforme en objectif ou en camp adverse'],
    ] },
    { name: 'Mécaniques', subskills: [
      ['Combos et animation cancels', 'Combos réussis à 100 % en outil d\'entraînement'],
      ['Choix de la cible', 'Je vise la bonne cible au bon moment'],
    ] },
  ],
  // [code, libellé, axe, sous-compétence]
  errorTypes: [
    ['MSV', 'Mort sans vision', 'Vision', 'Balise avant d\'avancer'],
    ['BRO', 'Back raté avant objectif', 'Clear et pathing', 'Timing des retours à la base'],
    ['OSI', 'Objectif lancé sans info', 'Contrôle des objectifs', 'Info sur le jungler adverse'],
    ['SMI', 'Châtiment perdu', 'Contrôle des objectifs', 'Châtiment'],
    ['GKN', 'Gank sur une lane pas prête', 'Ganks et contre-ganks', 'Choix de la lane'],
    ['CGK', 'Contre-gank manqué', 'Ganks et contre-ganks', 'Contre-gank'],
    ['TRK', 'Jungler adverse perdu de vue', 'Tracking du jungler adverse', 'Position à 3:15'],
    ['CLR', 'Clear lent ou camp oublié', 'Clear et pathing', 'Full clear optimisé'],
    ['AVC', 'Avance non convertie', 'Macro', 'Convertir une avance'],
    ['CMB', 'Combo raté', 'Mécaniques', 'Combos et animation cancels'],
  ],
  phases: [
    // Pas de durée fixe : une phase se termine quand ses critères sont atteints. Les erreurs se mesurent par le rang.
    { name: 'Monter d\'un palier', objective: 'Progresser en soloQ en corrigeant mes erreurs', criteria: [
      { label: 'Atteindre le rang visé en soloQ', kind: 'manuel', params: {} },
    ] },
    { name: 'Jouer en équipe', objective: 'Entrer dans une équipe qui joue des scrims réguliers', criteria: [
      { label: 'Structure rejointe', kind: 'manuel', params: {} },
    ] },
  ],
  // [jour 0=lundi, 'HH:MM', durée min, type, parties visées, libellé]
  template: { name: 'Semaine type', slots: [
    [0, '20:30', 90, 'ranked', 3, ''], [1, '20:30', 90, 'ranked', 3, ''], [2, '19:30', 45, 'review', null, 'Review des erreurs à revoir'],
    [3, '20:30', 90, 'ranked', 3, ''], [4, '20:30', 90, 'ranked', 3, ''], [5, '14:00', 30, 'entrainement', null, 'Combos'],
    [5, '15:00', 45, 'theorie', null, ''],
  ] },
};

/** Enregistre le contenu validé de l'assistant, en une transaction. */
function applyOnboarding(db, data) {
  const run = (sql, p) => db.prepare(sql).run(p);
  const now = Date.now();
  db.transaction(() => {
    const p = data.profile;
    run(`INSERT INTO profile (id, game_name, tag_line, region, role_main, role_secondary, start_rank, peak_rank, context, created_at)
      VALUES (1, @game_name, @tag_line, @region, @role_main, @role_secondary, @start_rank, @peak_rank, @context, @created_at)
      ON CONFLICT(id) DO UPDATE SET region = excluded.region, game_name = excluded.game_name, tag_line = excluded.tag_line, role_main = excluded.role_main,
      role_secondary = excluded.role_secondary, start_rank = excluded.start_rank, peak_rank = excluded.peak_rank, context = excluded.context, puuid = NULL`,
    { region: 'EUW', role_secondary: '', context: '', ...p, created_at: now });

    data.champions.forEach((c, i) => {
      run('INSERT OR IGNORE INTO champion (name, status, sort, created_at) VALUES (@name, @status, @sort, @now)', { name: c.name, status: c.status, sort: i, now });
      run("INSERT INTO pool_change (at, champion, action, to_status, reason) VALUES (@now, @name, 'ajout', @status, 'Assistant de démarrage')", { now, name: c.name, status: c.status });
    });

    const axisIds = {};
    const subIds = {};
    data.axes.forEach((a, i) => {
      const id = run('INSERT INTO axis (name, sort) VALUES (?, ?)', [a.name, i]).lastInsertRowid;
      axisIds[a.name] = id;
      a.subskills.forEach(([name, def, level = 'non_acquis'], j) => {
        const sid = run('INSERT INTO subskill (axis_id, name, mastery_def, level, sort) VALUES (?, ?, ?, ?, ?)', [id, name, def, level, j]).lastInsertRowid;
        run('INSERT INTO subskill_level_log (subskill_id, at, level) VALUES (?, ?, ?)', [sid, now, level]);
        subIds[`${a.name}/${name}`] = sid;
      });
    });

    const typeIds = {};
    for (const [code, label, axis, sub] of data.errorTypes) {
      if (!axisIds[axis]) continue;
      typeIds[code] = run('INSERT INTO error_type (code, label, axis_id, subskill_id, created_at) VALUES (?, ?, ?, ?, ?)', [code, label, axisIds[axis], subIds[`${axis}/${sub}`] ?? null, now]).lastInsertRowid;
    }
    // Type « erreur d'équipe » pour le journal de scrims, rattaché au premier axe macro trouvé.
    const macro = axisIds.Macro ?? Object.values(axisIds)[0];
    if (macro) run("INSERT OR IGNORE INTO error_type (code, label, axis_id, team, created_at) VALUES ('EQU', 'Erreur d''équipe', ?, 1, ?)", [macro, now]);

    let tplId = null;
    if (data.template?.slots?.length) {
      tplId = run('INSERT INTO schedule_template (name) VALUES (?)', [data.template.name]).lastInsertRowid;
      for (const [weekday, hhmm, dur, type, target, label] of data.template.slots) {
        const [h, m] = hhmm.split(':').map(Number);
        run('INSERT INTO schedule_slot (template_id, weekday, start_min, duration_min, type, target_games, label) VALUES (?, ?, ?, ?, ?, ?, ?)', [tplId, weekday, h * 60 + m, dur, type, target, label || null]);
      }
      run("INSERT INTO settings (key, value) VALUES ('active_template_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(tplId)]);
    }

    const today = new Date(now).toISOString().slice(0, 10);
    data.phases.forEach((ph, i) => {
      // Seule la première phase démarre ; les suivantes prennent leur date de début à l'activation.
      const id = run('INSERT INTO phase (name, objective, start_date, target_date, status, sort, template_id) VALUES (?, ?, ?, NULL, ?, ?, ?)',
        [ph.name, ph.objective, i === 0 ? today : null, i === 0 ? 'en_cours' : 'a_venir', i, i === 0 ? tplId : null]).lastInsertRowid;
      ph.criteria.forEach((c, j) => {
        const params = { ...c.params };
        if (params.code) { params.error_type_id = typeIds[params.code]; delete params.code; }
        run('INSERT INTO phase_criterion (phase_id, label, kind, params, sort) VALUES (?, ?, ?, ?, ?)', [id, c.label, c.kind, JSON.stringify(params), j]);
      });
    });

    run("INSERT INTO settings (key, value) VALUES ('onboarding_done', 'true'), ('journal_since', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [JSON.stringify(now)]);
  })();
}

module.exports = { DEFAULTS, applyOnboarding };
