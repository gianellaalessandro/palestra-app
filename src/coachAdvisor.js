// Motore di calcolo puro per l'assistente coach "Nutrizione + Allenamento".
// Nessuna dipendenza React/Supabase: solo funzioni deterministiche, testabili in isolamento.
// Nessuna chiamata a modelli linguistici — ogni numero e ogni soglia qui dentro viene da
// formule pubblicate (Mifflin-St Jeor, Katch-McArdle, regola ~7700 kcal/kg) e da letteratura
// sportiva citabile (range proteici, tassi di variazione del peso), mai da un "giudizio" opaco.

export const ACTIVITY_MULTIPLIERS = {
  sedentario: 1.2,
  leggero: 1.375,
  moderato: 1.55,
  attivo: 1.725,
  molto_attivo: 1.9,
};

// Range plausibili per un adulto reale: filtrano dati corrotti/errori di battitura (peso
// negativo, data di nascita nel futuro, uno zero di troppo) prima che possano produrre un BMR
// "plausibile" ma in realtà calcolato su un input impossibile — mai un numero senza aver
// verificato che l'input stesso abbia senso.
const PLAUSIBLE_RANGE = { weightKg: [20, 300], heightCm: [100, 250], age: [10, 120], leanMassKg: [10, 150] };
const inPlausibleRange = (v, key) => v != null && Number.isFinite(v) && v >= PLAUSIBLE_RANGE[key][0] && v <= PLAUSIBLE_RANGE[key][1];

// Mifflin-St Jeor (standard, richiede solo peso/altezza/età/sesso) oppure Katch-McArdle
// (più precisa per popolazioni allenate) quando è disponibile la massa magra da un'ultima
// misurazione impedenziometrica. Nessun default indovinato: se mancano i dati minimi, o non sono
// in un range umano plausibile, o il sesso non è riconoscibile come M/F (Mifflin-St Jeor richiede
// un sesso binario: non esiste un default onesto da assumere per "Altro"/non specificato), null.
export function estimateBMR({ weightKg, heightCm, age, gender, leanMassKg }) {
  const leanMass = leanMassKg != null ? Number(leanMassKg) : null;
  if (inPlausibleRange(leanMass, 'leanMassKg')) {
    return { bmr: Math.round(370 + 21.6 * leanMass), formula: 'katch-mcardle' };
  }
  const weight = weightKg != null ? Number(weightKg) : null;
  const height = heightCm != null ? Number(heightCm) : null;
  const ageNum = age != null ? Number(age) : null;
  if (!inPlausibleRange(weight, 'weightKg') || !inPlausibleRange(height, 'heightCm') || !inPlausibleRange(ageNum, 'age')) return null;
  const isFemale = gender === 'F' || gender === 'female' || gender === 'donna';
  const isMale = gender === 'M' || gender === 'male' || gender === 'uomo';
  if (!isFemale && !isMale) return null;
  const base = 10 * weight + 6.25 * height - 5 * ageNum;
  const bmr = isFemale ? base - 161 : base + 5;
  return { bmr: Math.round(bmr), formula: 'mifflin-st-jeor' };
}

export function estimateTDEE(bmr, activityLevel) {
  const mult = ACTIVITY_MULTIPLIERS[activityLevel];
  if (bmr == null || !mult) return null;
  return Math.round(bmr * mult);
}

// Target calorico consigliato in base all'obiettivo dichiarato: stessi offset già usati nei
// messaggi di generateRecommendations (200-300 kcal in bulk, 150-250 kcal in cut), qui come
// singolo numero di riferimento invece che come range descrittivo.
const CALORIE_TARGET_OFFSET = { bulk: 250, cut: -200, mantenimento: 0 };
export function estimateCalorieTarget(tdee, fase) {
  if (tdee == null) return null;
  const offset = CALORIE_TARGET_OFFSET[fase] ?? 0;
  return Math.round(tdee + offset);
}

// Trend di peso su regressione lineare semplice (minimi quadrati) sui punti della finestra
// recente. Richiede almeno 3 settimane di dati per essere considerato affidabile, altrimenti
// null esplicito — un plateau o un trend dedotto da 2 pesate non ha valore statistico.
export function computeWeightTrend(measurements, windowDays = 28) {
  const points = (measurements || [])
    .filter(m => m.weight != null && m.date)
    .map(m => ({ t: new Date(m.date).getTime(), w: Number(m.weight) }))
    .sort((a, b) => a.t - b.t);
  if (points.length < 2) return null;
  const latest = points[points.length - 1].t;
  const windowStart = latest - windowDays * 86400000;
  const windowed = points.filter(p => p.t >= windowStart);
  const usable = windowed.length >= 2 ? windowed : points;
  const spanDays = (usable[usable.length - 1].t - usable[0].t) / 86400000;
  // Sia lo span minimo di 3 settimane sia almeno 3 pesate: due sole pesate, anche a distanza di
  // settimane, non hanno valore statistico (una singola oscillazione di acqua le spiega già).
  if (spanDays < 21 || usable.length < 3) return null;

  const n = usable.length;
  const meanT = usable.reduce((a, p) => a + p.t, 0) / n;
  const meanW = usable.reduce((a, p) => a + p.w, 0) / n;
  let num = 0, den = 0;
  usable.forEach(p => { num += (p.t - meanT) * (p.w - meanW); den += (p.t - meanT) ** 2; });
  const slopePerMs = den === 0 ? 0 : num / den;
  const kgPerWeek = Math.round(slopePerMs * 86400000 * 7 * 1000) / 1000;
  const baseWeight = usable[0].w;
  // Percentuale settimanale = (kg/settimana ÷ peso base) × 100, arrotondata a 2 decimali.
  const pctPerWeek = baseWeight > 0 ? Math.round((kgPerWeek / baseWeight) * 100 * 100) / 100 : 0;
  const direction = Math.abs(kgPerWeek) < 0.02 ? 'stabile' : kgPerWeek > 0 ? 'salita' : 'discesa';
  return { kgPerWeek, pctPerWeek, weeksOfData: Math.round((spanDays / 7) * 10) / 10, direction };
}

// Medie di apporto sulla finestra + quanti giorni distinti sono stati effettivamente loggati
// (serve al controllo di affidabilità: 3 giorni su 28 non bastano per fidarsi della media).
export function computeLoggedIntakeAverages(foodLogRows, days = 28) {
  const cutoff = Date.now() - days * 86400000;
  const rows = (foodLogRows || []).filter(r => new Date(r.log_date).getTime() >= cutoff);
  const byDay = new Map();
  rows.forEach(r => {
    const d = r.log_date;
    if (!byDay.has(d)) byDay.set(d, { kcal: 0, p: 0, c: 0, f: 0 });
    const acc = byDay.get(d);
    acc.kcal += Number(r.kcal) || 0; acc.p += Number(r.protein) || 0;
    acc.c += Number(r.carbs) || 0; acc.f += Number(r.fat) || 0;
  });
  const daysLogged = byDay.size;
  if (daysLogged === 0) return { avgKcal: null, avgProtein: null, avgCarbs: null, avgFat: null, daysLogged: 0 };
  const totals = [...byDay.values()].reduce((a, d) => ({
    kcal: a.kcal + d.kcal, p: a.p + d.p, c: a.c + d.c, f: a.f + d.f,
  }), { kcal: 0, p: 0, c: 0, f: 0 });
  return {
    avgKcal: Math.round(totals.kcal / daysLogged),
    avgProtein: Math.round((totals.p / daysLogged) * 10) / 10,
    avgCarbs: Math.round((totals.c / daysLogged) * 10) / 10,
    avgFat: Math.round((totals.f / daysLogged) * 10) / 10,
    daysLogged,
  };
}

// Valuta l'ultima settimana di diario alimentare rispetto agli obiettivi impostati dal coach
// (nutrition_targets), non al TDEE stimato: qui l'obiettivo è già un numero concreto scelto dal
// coach per quel cliente, quindi il confronto diretto è più utile e non richiede dati
// antropometrici (peso/altezza/età) che il contacalorie non ha bisogno di chiedere. Stesso stile
// di generateRecommendations: ogni messaggio porta i numeri reali che l'hanno generato (basis).
const WEEKLY_GOOD_DAYS = 5; // giorni loggati su 7 per considerare la settimana "tracciata bene"
const WEEKLY_KCAL_MARGIN = 150; // kcal/giorno di scarto tollerato prima di segnalare surplus/deficit

// Scarto medio di proteine/carboidrati rispetto al target, con alimenti concreti (nome + grammi,
// via suggestFoodsForNutrient più sotto) per colmarlo — non solo "ti mancano Xg", ma cosa mangiare
// per arrivarci davvero. Usata sia dal report settimanale dell'atleta (assessWeeklyDietReport)
// sia dalla vista "Dieta" del coach per qualsiasi periodo (7/30/90 giorni): a differenza di
// generateMealSuggestions (gap della singola giornata in corso), qui il gap è una MEDIA
// giornaliera su un periodo più lungo, quindi il messaggio parla sempre di "al giorno", mai di
// "oggi". candidateFoods è opzionale: senza alimenti disponibili resta comunque il numero del gap,
// mai un nome di alimento inventato.
const MACRO_GAP_MARGIN = { p: 0.85, c: 0.85 }; // sotto l'85% del target medio: da correggere
const MACRO_GAP_LABELS = { p: 'Proteine medie', c: 'Carboidrati medi' };
export function assessMacroGaps({ avgProtein, avgCarbs, targetProtein, targetCarbs, candidateFoods }) {
  const messages = [];
  const check = (key, id, avgValue, targetValue) => {
    if (targetValue == null || avgValue == null) return;
    if (avgValue >= targetValue * MACRO_GAP_MARGIN[key]) return;
    const gap = Math.round((targetValue - avgValue) * 10) / 10;
    const foods = suggestFoodsForNutrient({ key, gramsNeeded: gap, candidateFoods });
    const opzioni = foods.length ? ` Ad esempio, ogni giorno potresti aggiungere ${foods.map(f => `${f.grams}g di ${f.name}`).join(' oppure ')}.` : '';
    messages.push({
      id, severity: 'action',
      message: `${MACRO_GAP_LABELS[key]} (${avgValue}g) sotto il target (${targetValue}g) di circa ${gap}g/giorno.${opzioni}`,
      basis: { avgValue, targetValue, gap, foods },
    });
  };
  check('p', 'proteine-basse', avgProtein, targetProtein);
  check('c', 'carboidrati-bassi', avgCarbs, targetCarbs);
  return messages;
}

export function assessWeeklyDietReport({ avgKcal, avgProtein, avgCarbs, daysLogged, targetKcal, targetProtein, targetCarbs, candidateFoods }) {
  const messages = [];
  if (!daysLogged) {
    messages.push({ id: 'nessun-dato', severity: 'info', message: 'Nessun pasto registrato questa settimana: non c\'è ancora nulla su cui basare un consiglio.' });
    return messages;
  }
  if (daysLogged < WEEKLY_GOOD_DAYS) {
    messages.push({
      id: 'pochi-giorni-loggati', severity: 'warning',
      message: `Pasti registrati solo ${daysLogged} giorni su 7: logga ogni giorno per un quadro più affidabile.`,
      basis: { daysLogged },
    });
  }
  if (targetKcal != null && avgKcal != null) {
    const diff = Math.round(avgKcal - targetKcal);
    if (Math.abs(diff) > WEEKLY_KCAL_MARGIN) {
      messages.push({
        id: diff > 0 ? 'kcal-sopra-target' : 'kcal-sotto-target', severity: 'action',
        message: diff > 0
          ? `Kcal medie (${avgKcal}) sopra il target (${targetKcal}) di circa ${diff}/giorno: valuta di ridurre leggermente le porzioni.`
          : `Kcal medie (${avgKcal}) sotto il target (${targetKcal}) di circa ${Math.abs(diff)}/giorno: valuta di aumentare leggermente le porzioni.`,
        basis: { avgKcal, targetKcal, diff },
      });
    }
  }
  messages.push(...assessMacroGaps({ avgProtein, avgCarbs, targetProtein, targetCarbs, candidateFoods }));
  if (messages.length === 0 && daysLogged >= WEEKLY_GOOD_DAYS) {
    messages.push({
      id: 'settimana-in-linea', severity: 'positive',
      message: 'Settimana in linea con gli obiettivi: kcal e proteine nella norma, buona costanza nel registrare i pasti. Continua così.',
      basis: { daysLogged, avgKcal, targetKcal },
    });
  }
  return messages;
}

// ---------- SUGGERIMENTI PASTO IN TEMPO REALE ----------
// A differenza di assessWeeklyDietReport (bilancio SETTIMANALE, per il coach): questi consigli
// sono per l'atleta, durante la GIORNATA stessa, con l'obiettivo di rispettare il piano già
// assegnato dal coach (nutrition_targets) — mai proporne uno diverso. Alimenti concreti scelti tra
// quelli già presenti in app (libreria del coach, database generico, preferiti dell'utente):
// nessuna chiamata esterna, nessun costo aggiuntivo. Senza un target impostato dal coach per un
// dato macro, quel macro non genera alcun consiglio — mai un numero senza un obiettivo reale a cui
// riferirlo.
const MEAL_SUGGESTION_KCAL_MARGIN = 100; // scarto kcal sotto/sopra cui non segnaliamo "vicino/superato"
const MEAL_SUGGESTION_MIN_GAP_G = 8; // sotto questa soglia di grammi mancanti/in eccesso non segnaliamo nulla
const NUTRIENT_MIN_PER_100G = { p: 12, c: 15, f: 8 }; // soglia minima per considerare un alimento una "fonte" di quel macro
const NUTRIENT_LABELS = { p: 'proteine', c: 'carboidrati', f: 'grassi' };
// Alimenti già noti al cliente (preferiti) o aggiunti apposta dal coach hanno la precedenza, a
// parità di efficienza nutrizionale, su un alimento generico mai usato prima: più probabile che
// vengano davvero mangiati. Non ribalta mai una differenza di efficienza marcata, la spunta solo
// nei casi comparabili.
const SOURCE_PRIORITY = { favorite: 1.15, coach: 1.08, generic: 1 };

// Grammi del nutriente per 100 kcal: più alto è, più l'alimento fornisce quel nutriente "a basso
// costo calorico" — utile soprattutto quando il budget di kcal residuo è stretto (stessa logica
// per cui un PT consiglia petto di pollo/yogurt greco 0% invece di un alimento ugualmente
// proteico ma molto più calorico).
function nutrientEfficiency(food, key) {
  const perHundred = Number(food[key]) || 0;
  const kcal = Number(food.kcal) || 0;
  if (kcal <= 0) return perHundred > 0 ? Infinity : 0;
  return (perHundred / kcal) * 100;
}

// Sceglie, tra gli alimenti candidati, quelli più adatti a colmare i grammi mancanti di un
// singolo macronutriente, con una quantità realistica per un pasto (mai "2g" o "1.2kg" di un
// alimento). Restituisce al più maxResults alimenti distinti, dal più al meno efficiente.
export function suggestFoodsForNutrient({ key, gramsNeeded, candidateFoods, maxResults = 2 }) {
  if (!gramsNeeded || gramsNeeded < MEAL_SUGGESTION_MIN_GAP_G) return [];
  const minPer100g = NUTRIENT_MIN_PER_100G[key] || 10;
  const candidates = (candidateFoods || [])
    .filter(f => f && f.n && Number.isFinite(Number(f[key])) && Number(f[key]) >= minPer100g)
    .map(f => {
      const per100g = Number(f[key]);
      const grams = Math.round((gramsNeeded / per100g) * 100);
      const priority = SOURCE_PRIORITY[f.source] || 1;
      return {
        name: f.n, grams, kcal: Math.round(((Number(f.kcal) || 0) * grams) / 100),
        score: nutrientEfficiency(f, key) * priority,
      };
    })
    // Scarta quantità non realistiche per un singolo alimento in un pasto: troppo poco (sotto i
    // 20g, praticamente un assaggio) o troppo (sopra i 400g, non un suggerimento credibile).
    .filter(c => c.grams >= 20 && c.grams <= 400)
    .sort((a, b) => b.score - a.score);
  const seen = new Set();
  const picked = [];
  for (const c of candidates) {
    if (seen.has(c.name)) continue;
    seen.add(c.name);
    picked.push({ name: c.name, grams: c.grams, kcal: c.kcal });
    if (picked.length >= maxResults) break;
  }
  return picked;
}

// Orchestratore: confronta quanto già assunto oggi (consumed) con l'obiettivo del coach
// (targets, stesso schema di nutrition_targets: kcal/protein/carbs/fats) e produce consigli
// concreti e coerenti tra loro. Se le kcal sono già ampiamente superate, non propone di
// aggiungere altri carboidrati/grassi (contraddirebbe "mangia più leggero"): le proteine restano
// comunque suggerite, perché a parità di sforamento calorico è la correzione giusta per il resto
// della giornata (meno carbo/grassi, non meno proteine).
export function generateMealSuggestions({ targets, consumed, candidateFoods, fase }) {
  if (!targets) return [];
  const remaining = {
    kcal: targets.kcal != null ? Math.round(targets.kcal - (Number(consumed?.kcal) || 0)) : null,
    p: targets.protein != null ? Math.round((targets.protein - (Number(consumed?.p) || 0)) * 10) / 10 : null,
    c: targets.carbs != null ? Math.round((targets.carbs - (Number(consumed?.c) || 0)) * 10) / 10 : null,
    f: targets.fats != null ? Math.round((targets.fats - (Number(consumed?.f) || 0)) * 10) / 10 : null,
  };
  const suggestions = [];
  const kcalAmpiamenteSuperate = remaining.kcal != null && remaining.kcal < -MEAL_SUGGESTION_KCAL_MARGIN;

  if (remaining.kcal != null) {
    if (kcalAmpiamenteSuperate) {
      suggestions.push({
        id: 'kcal-superate', severity: 'warning', nutrient: null,
        message: `Hai superato di circa ${Math.abs(remaining.kcal)} kcal l'obiettivo di oggi: per il prossimo pasto scegli qualcosa di più leggero (fonte proteica magra e verdura, poco condimento).`,
        basis: { remainingKcal: remaining.kcal },
      });
    } else if (remaining.kcal <= MEAL_SUGGESTION_KCAL_MARGIN) {
      suggestions.push({
        id: 'kcal-quasi-raggiunte', severity: 'info', nutrient: null,
        message: `Hai quasi raggiunto il tuo obiettivo di oggi (circa ${Math.max(0, remaining.kcal)} kcal rimaste): per l'ultimo pasto scegli una fonte proteica magra e verdura.`,
        basis: { remainingKcal: remaining.kcal },
      });
    }
  }

  ['p', 'c', 'f'].forEach(key => {
    const gap = remaining[key];
    if (gap == null) return;
    if (gap > MEAL_SUGGESTION_MIN_GAP_G) {
      // Con le kcal già ampiamente superate, aggiungere altri carboidrati/grassi contraddirebbe
      // il consiglio di alleggerire: solo le proteine restano una correzione coerente in quel caso.
      if (kcalAmpiamenteSuperate && key !== 'p') return;
      const foods = suggestFoodsForNutrient({ key, gramsNeeded: gap, candidateFoods });
      if (foods.length === 0) return;
      const opzioni = foods.map(f => `${f.grams}g di ${f.name}`).join(' oppure ');
      const notaFase = key === 'p' && fase === 'bulk' ? ' Le proteine contano doppio in fase Bulk, per sostenere la crescita muscolare.' : '';
      suggestions.push({
        id: `${key}-basso`, severity: 'action', nutrient: key,
        message: `Ti mancano circa ${Math.round(Math.abs(gap))}g di ${NUTRIENT_LABELS[key]}. Potresti aggiungere ${opzioni}.${notaFase}`,
        basis: { gap, foods },
      });
    } else if (gap < -MEAL_SUGGESTION_MIN_GAP_G) {
      suggestions.push({
        id: `${key}-alto`, severity: 'info', nutrient: key,
        message: `Hai già superato l'obiettivo di ${NUTRIENT_LABELS[key]} di oggi di circa ${Math.round(Math.abs(gap))}g: nei prossimi pasti puoi limitarne le fonti.`,
        basis: { gap },
      });
    }
  });

  return suggestions;
}

// Bilancio calorico giornaliero implicito dal trend di peso reale, indipendente dal diario:
// 1 kg di variazione di massa corporea ≈ 7700 kcal (approssimazione standard, stessa usata da
// strumenti come MacroFactor per validare il self-report).
const KCAL_PER_KG = 7700;
export function estimateImpliedBalance(kgPerWeek) {
  if (kgPerWeek == null) return null;
  return Math.round((kgPerWeek * KCAL_PER_KG) / 7);
}

// Confronta il bilancio che il peso reale implica con quello che il diario dichiara (kcal
// medie loggate - TDEE stimato). Se il peso reale implica un bilancio molto più alto di quello
// loggato (si mangia più di quanto si logga), il diario è probabilmente incompleto: meglio dirlo
// esplicitamente che generare un consiglio numerico su un dato inaffidabile. Il verso conta: solo
// "reale > loggato" è sottostima — il caso opposto (si logga più di quanto il trend reale implichi)
// non ha una spiegazione univoca (TDEE stimato per difetto, dispendio più alto del previsto, ecc.)
// e non viene segnalato come sottostima.
// Due soglie invece di una: uno scarto ampio (probabilmente manca un pasto intero) merita un
// avviso deciso, uno scarto piccolo ma sistematico (probabilmente manca una voce minore: un
// condimento, una bevanda) merita solo un promemoria leggero, non lo stesso allarme.
const UNDERREPORTING_GAP_KCAL = 400;
const MILD_UNDERREPORTING_GAP_KCAL = 200;
export function assessLoggingReliability({ impliedBalance, avgLoggedKcal, tdee, daysLogged, totalWindowDays }) {
  if (daysLogged == null || totalWindowDays == null || daysLogged / totalWindowDays < 0.5) return 'dati_insufficienti';
  if (impliedBalance == null || avgLoggedKcal == null || tdee == null) return 'dati_insufficienti';
  const loggedBalance = avgLoggedKcal - tdee;
  const gap = impliedBalance - loggedBalance;
  if (gap > UNDERREPORTING_GAP_KCAL) return 'probabile_sottostima';
  if (gap > MILD_UNDERREPORTING_GAP_KCAL) return 'possibile_lieve_sottostima';
  return 'coerente';
}

// % giorni con almeno un pasto loggato + % sessioni fatte vs pianificate, media pesata.
export function computeAdherenceScore({ foodDaysLogged, totalDays, sessionsCompleted, sessionsPlanned }) {
  const dietPct = totalDays > 0 ? Math.min(1, foodDaysLogged / totalDays) : null;
  const trainingPct = sessionsPlanned > 0 ? Math.min(1, sessionsCompleted / sessionsPlanned) : null;
  const parts = [dietPct, trainingPct].filter(p => p != null);
  if (parts.length === 0) return null;
  return Math.round((parts.reduce((a, p) => a + p, 0) / parts.length) * 100);
}

// Punteggio di recupero da check-in soggettivi già raccolti (energia/sonno alti, indolenzimento
// basso). Richiede almeno 3 check-in nella finestra, altrimenti non abbastanza dati.
export function computeRecoveryScore(checkIns, windowDays = 14) {
  const cutoff = Date.now() - windowDays * 86400000;
  const recent = (checkIns || []).filter(c => c.date && new Date(c.date).getTime() >= cutoff);
  if (recent.length < 3) return null;
  const avg = (key) => recent.reduce((a, c) => a + (Number(c[key]) || 0), 0) / recent.length;
  const energy = avg('energy'), sleep = avg('sleep'), soreness = avg('soreness');
  const score = ((energy + sleep + (10 - soreness)) / 30) * 100;
  return Math.round(Math.max(0, Math.min(100, score)));
}

// Percentuale di scarico per un singolo esercizio già identificato in stallo (il chiamante decide
// SE scaricare; questa funzione decide solo DI QUANTO). Non un valore fisso: è la somma di segnali
// osservabili, ciascuno limitato e documentato, sul presupposto che uno stallo di 2 sedute con un
// solo rep mancante non giustifichi lo stesso scarico di uno stallo di 5 sedute con metà serie
// saltate. Il totale resta sempre clampato in un range professionalmente sensato — mai uno scarico
// simbolico che non produce recupero, mai uno scarico che affossa la progressione oltre il necessario.
const DELOAD_BASE_PCT = 10;
const DELOAD_MIN_PCT = 8;
const DELOAD_MAX_PCT = 25;
export function computeDeloadPercent({ consecutiveFailedSessions, avgCompletionRate, categoria, recoveryScore }) {
  let pct = DELOAD_BASE_PCT;

  // Ogni sessione fallita oltre la soglia minima che ha fatto scattare lo stallo (2-3 a seconda
  // della fase, decise dal chiamante) approfondisce lo scarico: +2% a sessione, fino a +8 — uno
  // stallo cronico pesa più di uno appena rilevato, ma non in modo illimitato.
  const extraSessions = Math.max(0, Math.round(consecutiveFailedSessions || 0) - 2);
  pct += Math.min(8, extraSessions * 2);

  // Quanto si è mancato, non solo se: avgCompletionRate è la frazione media di serie/ripetizioni
  // portate a termine nelle sedute in stallo (1 = quasi tutto completato, 0 = quasi nulla). Fermarsi
  // a un rep dall'obiettivo non è lo stesso segnale di fermarsi a metà scheda.
  if (avgCompletionRate != null && Number.isFinite(avgCompletionRate)) {
    const shortfall = Math.max(0, Math.min(1, 1 - avgCompletionRate));
    pct += shortfall * 8; // fino a +8 quando il completamento medio è vicino allo 0%
  }

  // I multiarticolari accumulano più fatica sistemica/neurale dei monoarticolari a parità di
  // stallo: stessa distinzione già usata per lo step di progressione (stepPercent in
  // calcolaSuggerimentoCarico), applicata simmetricamente allo scarico.
  if (categoria && categoria !== 'isolamento') pct += 2;

  // Stato di recupero da check-in soggettivi (computeRecoveryScore): con dati insufficienti (null)
  // nessuna correzione viene applicata — mai un aggiustamento inventato senza il dato che lo giustifichi.
  if (recoveryScore != null) {
    if (recoveryScore < 40) pct += 5;
    else if (recoveryScore > 75) pct -= 3;
  }

  return Math.round(Math.max(DELOAD_MIN_PCT, Math.min(DELOAD_MAX_PCT, pct)));
}

// Tonnellaggio settimanale (stesso calcolo di sessionVolume in CoachAnalytics.jsx) + proxy di
// intensità via 1RM stimato per serie (formula di Epley), senza richiedere un campo RPE nuovo.
function epley1RM(weight, reps) {
  if (!weight || !reps) return 0;
  return weight * (1 + reps / 30);
}
export function computeTrainingLoad(workoutSessions, windowDays = 28) {
  const cutoff = Date.now() - windowDays * 86400000;
  const recent = (workoutSessions || []).filter(s => s.date && new Date(s.date).getTime() >= cutoff);
  if (recent.length === 0) return { sessionsInWindow: 0, weeklyTonnage: 0, avgEstimated1RM: null };
  let tonnage = 0, e1rmSum = 0, e1rmCount = 0;
  recent.forEach(s => {
    (s.exercises_data || []).forEach(ex => {
      (ex.sets || []).filter(set => set.done).forEach(set => {
        const w = Number(set.weight) || 0, r = Number(set.reps) || 0;
        tonnage += w * r;
        if (w > 0 && r > 0) { e1rmSum += epley1RM(w, r); e1rmCount++; }
      });
    });
  });
  const weeks = windowDays / 7;
  return {
    sessionsInWindow: recent.length,
    weeklyTonnage: Math.round(tonnage / weeks),
    avgEstimated1RM: e1rmCount > 0 ? Math.round(e1rmSum / e1rmCount) : null,
  };
}

const PROTEIN_RANGE_G_PER_KG = [1.6, 2.2];
const WEEKLY_PCT_RANGE = { bulk: [0.25, 0.5], cut: [-1, -0.5] };

function classifyPerKg(perKg, range) {
  if (perKg == null) return null;
  if (perKg < range[0]) return 'basso';
  if (perKg > range[1]) return 'alto';
  return 'adeguato';
}

// Arrotonda un valore assoluto (g o mg) a "per kg di peso corporeo" con 2 decimali. weightKg deve
// essere strettamente positivo perché il risultato abbia senso (nessuna divisione per zero o per
// pesi negativi non plausibili): stessa guardia già usata da tutti i chiamanti prima di questa
// estrazione.
function roundPerKg(value, weightKg) {
  return (value != null && weightKg > 0) ? Math.round((value / weightKg) * 100) / 100 : null;
}

// Regole soglia-per-soglia da letteratura sportiva concordata col coach. Ogni voce porta i
// numeri reali che l'hanno fatta scattare (`basis`): nessun consiglio senza i dati che lo
// giustificano, nessuna frase generica.
export function generateRecommendations({ fase, weightTrend, tdee, avgLoggedKcal, weightKg, avgLoggedProtein, trainingLoad, loggingReliability }) {
  const recs = [];
  if (loggingReliability === 'probabile_sottostima') {
    recs.push({
      id: 'diario-incompleto', severity: 'warning',
      message: 'Il peso reale implica un bilancio calorico diverso da quello che risulta dal diario: probabilmente non viene loggato tutto quello che si mangia.',
      basis: { avgLoggedKcal, tdee },
    });
  } else if (loggingReliability === 'possibile_lieve_sottostima') {
    recs.push({
      id: 'diario-lieve-incompleto', severity: 'info',
      message: 'Il peso reale implica un bilancio leggermente diverso da quello loggato: potrebbe mancare qualche voce minore (condimenti, bevande, snack). Non è ancora un problema serio, ma da tenere d\'occhio.',
      basis: { avgLoggedKcal, tdee },
    });
  }
  if (weightTrend && tdee != null && avgLoggedKcal != null) {
    if (fase === 'bulk' && weightTrend.direction === 'stabile' && weightTrend.weeksOfData >= 3) {
      recs.push({
        id: 'bulk-plateau', severity: 'action',
        message: `Il peso è stabile da ${weightTrend.weeksOfData} settimane in fase Bulk: aumenta di circa 200-300 kcal al giorno per riprendere la progressione.`,
        basis: { weeksOfData: weightTrend.weeksOfData, avgLoggedKcal, tdee },
      });
    }
    if (fase === 'cut' && weightTrend.direction === 'stabile' && weightTrend.weeksOfData >= 3) {
      recs.push({
        id: 'cut-plateau', severity: 'action',
        message: `Il peso è stabile da ${weightTrend.weeksOfData} settimane in fase Cut: riduci di circa 150-250 kcal al giorno per riprendere il deficit.`,
        basis: { weeksOfData: weightTrend.weeksOfData, avgLoggedKcal, tdee },
      });
    }
    if (fase === 'cut' && weightTrend.pctPerWeek < WEEKLY_PCT_RANGE.cut[0] * 1.6) {
      recs.push({
        id: 'cut-troppo-veloce', severity: 'warning',
        message: `Il calo di peso è di circa ${Math.abs(weightTrend.pctPerWeek)}%/settimana, sopra il range consigliato (0.5-1%): aumenta leggermente le calorie per preservare la massa magra.`,
        basis: { pctPerWeek: weightTrend.pctPerWeek },
      });
    }
    if (fase === 'bulk' && weightTrend.pctPerWeek > WEEKLY_PCT_RANGE.bulk[1] * 1.6) {
      recs.push({
        id: 'bulk-troppo-veloce', severity: 'warning',
        message: `L'aumento di peso è di circa ${weightTrend.pctPerWeek}%/settimana, sopra il range consigliato per una crescita muscolare pulita (0.25-0.5%): riduci leggermente le calorie.`,
        basis: { pctPerWeek: weightTrend.pctPerWeek },
      });
    }
    // Zona intermedia tra "range ottimale" e soglia d'allarme: né in linea né abbastanza veloce
    // da giustificare un'azione, ma merita comunque un promemoria informativo invece di restare
    // silenziosa (mutualmente esclusiva con gli avvisi "troppo veloce" sopra: confini adiacenti,
    // mai sovrapposti).
    if (fase === 'cut' && weightTrend.pctPerWeek < WEEKLY_PCT_RANGE.cut[0] && weightTrend.pctPerWeek >= WEEKLY_PCT_RANGE.cut[0] * 1.6) {
      recs.push({
        id: 'cut-leggermente-veloce', severity: 'info',
        message: `Il calo di peso è di circa ${Math.abs(weightTrend.pctPerWeek)}%/settimana, leggermente sopra il range ottimale (0.5-1%): non è ancora un problema, ma tienilo d'occhio nelle prossime settimane.`,
        basis: { pctPerWeek: weightTrend.pctPerWeek },
      });
    }
    if (fase === 'bulk' && weightTrend.pctPerWeek > WEEKLY_PCT_RANGE.bulk[1] && weightTrend.pctPerWeek <= WEEKLY_PCT_RANGE.bulk[1] * 1.6) {
      recs.push({
        id: 'bulk-leggermente-sopra', severity: 'info',
        message: `L'aumento di peso è di circa ${weightTrend.pctPerWeek}%/settimana, leggermente sopra il range ottimale per una crescita pulita (0.25-0.5%): non è ancora un problema, ma tienilo d'occhio nelle prossime settimane.`,
        basis: { pctPerWeek: weightTrend.pctPerWeek },
      });
    }
  }
  if (avgLoggedProtein != null && weightKg > 0) {
    const perKg = roundPerKg(avgLoggedProtein, weightKg);
    if (classifyPerKg(perKg, PROTEIN_RANGE_G_PER_KG) === 'basso') {
      recs.push({
        id: 'proteine-basse', severity: 'action',
        message: `L'apporto proteico medio è di circa ${perKg} g/kg, sotto il range consigliato (1.6-2.2 g/kg) per il volume di allenamento svolto: aumenta le proteine nei prossimi pasti.`,
        basis: { proteinPerKg: perKg, avgLoggedProtein, weightKg },
      });
    }
  }
  if (tdee != null && avgLoggedKcal != null) {
    const diff = avgLoggedKcal - tdee;
    if (fase === 'mantenimento' && Math.abs(diff) > 300) {
      recs.push({
        id: 'fuori-mantenimento', severity: 'warning',
        message: diff > 0
          ? `Le kcal medie loggate superano il fabbisogno stimato di circa ${diff} kcal: rivedi le porzioni se l'obiettivo è il mantenimento.`
          : `Le kcal medie loggate sono sotto il fabbisogno stimato di circa ${Math.abs(diff)} kcal: rivedi le porzioni se l'obiettivo è il mantenimento.`,
        basis: { avgLoggedKcal, tdee, diff },
      });
    }
  }
  return recs;
}

// Elenco esplicito dei campi obbligatori ancora mancanti, per mostrare all'utente esattamente
// cosa compilare invece di un generico "dati insufficienti". Se è disponibile la massa magra
// (Katch-McArdle), peso/altezza/età/sesso non sono più indispensabili per il BMR — restano
// comunque utili altrove (trend di peso, ecc.) ma non bloccano il calcolo del TDEE. Usa le stesse
// soglie di plausibilità e lo stesso riconoscimento binario del sesso di estimateBMR: se un campo
// è fuori range o il sesso non è riconoscibile, va segnalato come mancante allo stesso modo, non
// solo quando è letteralmente vuoto — altrimenti "TDEE non calcolabile" comparirebbe senza dire
// perché (es. sesso "Altro": non vuoto, ma comunque inutilizzabile da Mifflin-St Jeor).
export function computeMissingRequiredFields({ weightKg, heightCm, age, gender, activityLevel, leanMassKg }) {
  const missing = [];
  const hasLeanMass = inPlausibleRange(leanMassKg != null ? Number(leanMassKg) : null, 'leanMassKg');
  if (!hasLeanMass) {
    if (!inPlausibleRange(weightKg != null ? Number(weightKg) : null, 'weightKg')) missing.push('peso');
    if (!inPlausibleRange(heightCm != null ? Number(heightCm) : null, 'heightCm')) missing.push('altezza');
    if (!inPlausibleRange(age != null ? Number(age) : null, 'age')) missing.push('data di nascita');
    const isFemale = gender === 'F' || gender === 'female' || gender === 'donna';
    const isMale = gender === 'M' || gender === 'male' || gender === 'uomo';
    if (!isFemale && !isMale) missing.push('sesso');
  }
  if (!activityLevel) missing.push('livello di attività');
  return missing;
}

// ---------- CONSIGLI INTEGRAZIONE (educativi, mai prescrittivi) ----------
// Motore a regole per gli integratori sportivi più comuni. Copre solo le sostanze esplicitamente
// elencate in SUPPLEMENT_ALIASES: per qualunque altro nome scritto dal cliente non viene generato
// alcun consiglio specifico (finisce in `unrecognized`) — stessa filosofia del resto del file, mai
// un suggerimento su una sostanza che il motore non conosce davvero. Disponibile anche senza
// scheda di allenamento o piano alimentare: usa i dati del profilo/diario se ci sono, altrimenti
// resta comunque utile con consigli educativi generici. Non è un database clinico di interazioni
// farmacologiche: linguaggio sempre prudente ("potresti valutare…", "generalmente…") e mai
// un'indicazione medica o una modifica di dosaggio prescrittiva.
export const SUPPLEMENT_DISCLAIMER = 'I consigli forniti da Coach AI sono a scopo informativo e non costituiscono prescrizioni mediche, nutrizionali o farmacologiche. Per dubbi specifici o condizioni di salute particolari, rivolgiti sempre al tuo medico o a un professionista qualificato.';

function normalizeSupplementText(s) {
  return (s || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

const SUPPLEMENT_ALIASES = {
  creatina: ['creatina', 'creatine'],
  proteine: ['proteine', 'whey', 'protein', 'siero del latte', 'caseina'],
  aminoacidi: ['aminoacidi', 'amminoacidi', 'bcaa', 'eaa', 'ramificati'],
  omega3: ['omega 3', 'omega3', 'olio di pesce', 'fish oil', 'epa dha', 'epa/dha'],
  vitaminaD: ['vitamina d', 'vit d', 'colecalciferolo', 'vitd'],
  magnesio: ['magnesio', 'magnesium'],
  elettroliti: ['elettroliti', 'sali minerali', 'electrolyte'],
  caffeina: ['caffeina', 'caffeine', 'pre workout', 'pre-workout', 'preworkout'],
  betaAlanina: ['beta alanina', 'beta-alanina', 'beta alanine', 'betalanina'],
  glutammina: ['glutammina', 'glutamine', 'l-glutammina', 'l-glutamine'],
  zma: ['zma', 'zinco magnesio', 'zinc magnesium'],
  multivitaminico: ['multivitaminico', 'multivitamin', 'multi vitaminico'],
  collagene: ['collagene', 'collagen'],
  citrullina: ['citrullina', 'citrulline'],
  melatonina: ['melatonina', 'melatonin'],
  taurina: ['taurina', 'taurine'],
};

// Unica fonte di verità per gli obiettivi selezionabili nel form "🧪 Integrazione" (usata sia dal
// form di raccolta dati sia dal motore di consigli sotto): evita che UI e regole divergano su id o
// etichetta. Nome leggibile per ogni sostanza, per messaggi in linguaggio naturale.
export const SUPPLEMENT_GOALS = [
  { id: 'massa', label: 'Aumento massa muscolare' },
  { id: 'dimagrimento', label: 'Dimagrimento' },
  { id: 'performance', label: 'Performance' },
  { id: 'recupero', label: 'Recupero' },
  { id: 'forza', label: 'Forza' },
  { id: 'benessere', label: 'Benessere generale' },
];
export function supplementGoalLabel(id) {
  return SUPPLEMENT_GOALS.find(g => g.id === id)?.label || id;
}
const SUPPLEMENT_DISPLAY_NAMES = {
  creatina: 'la creatina', proteine: 'le proteine in polvere', aminoacidi: 'gli aminoacidi',
  omega3: "l'omega-3", vitaminaD: 'la vitamina D', magnesio: 'il magnesio',
  elettroliti: 'gli elettroliti', caffeina: 'la caffeina',
  betaAlanina: 'la beta-alanina', glutammina: 'la glutammina', zma: 'lo ZMA',
  multivitaminico: 'il multivitaminico', collagene: 'il collagene', citrullina: 'la citrullina',
  melatonina: 'la melatonina', taurina: 'la taurina',
};

// Obiettivi per cui ciascuna sostanza ha il supporto più solido in letteratura sportiva: usato
// solo per un confronto informativo col campo "Obiettivo principale" che il cliente dichiara per
// quell'integratore — mai per dire che una scelta è "sbagliata", solo per segnalare quando
// l'obiettivo dichiarato non è tra quelli più comunemente associati a quella sostanza, cosi' il
// cliente puo' verificarlo col coach invece di darlo per scontato.
const SUPPLEMENT_GOAL_RELEVANCE = {
  creatina: ['massa', 'forza', 'performance'],
  proteine: ['massa', 'dimagrimento', 'recupero', 'performance'],
  aminoacidi: ['massa', 'performance', 'recupero'],
  omega3: ['recupero', 'benessere'],
  vitaminaD: ['benessere'],
  magnesio: ['recupero', 'benessere'],
  elettroliti: ['performance', 'dimagrimento'],
  caffeina: ['performance', 'forza', 'dimagrimento'],
  betaAlanina: ['performance', 'forza'],
  glutammina: ['recupero', 'benessere'],
  zma: ['recupero', 'benessere'],
  multivitaminico: ['benessere'],
  collagene: ['recupero', 'benessere'],
  citrullina: ['performance', 'forza'],
  melatonina: ['recupero', 'benessere'],
  taurina: ['performance', 'recupero'],
};

// Senza un obiettivo dichiarato per quell'integratore, nessun messaggio: mai dedurre un giudizio di
// coerenza su un dato che il cliente non ha fornito.
function checkGoalCoherence(key, goal) {
  if (!goal) return null;
  const relevant = SUPPLEMENT_GOAL_RELEVANCE[key];
  if (!relevant) return null;
  const name = SUPPLEMENT_DISPLAY_NAMES[key] || key;
  const goalLabel = supplementGoalLabel(goal);
  if (relevant.includes(goal)) {
    return suppMsg('positivo', `${key}-obiettivo-coerente`, `L'obiettivo che hai indicato per ${name} (${goalLabel}) è coerente con gli usi più supportati in letteratura per questa sostanza.`, { goal });
  }
  const altLabels = relevant.map(supplementGoalLabel).join(', ');
  return suppMsg('consiglio', `${key}-obiettivo-da-verificare`, `Hai indicato "${goalLabel}" come obiettivo per ${name}, ma questa sostanza è più comunemente associata ad altri obiettivi (${altLabels}). Non è necessariamente una scelta sbagliata, ma può valere la pena verificarla con il tuo coach.`, { goal });
}
// Vince l'alias più lungo (più specifico) tra tutti quelli che compaiono nel testo, non il primo
// per ordine di inserimento in SUPPLEMENT_ALIASES: un alias corto di una sostanza (es. "magnesio")
// può comparire come sottostringa dentro un alias più specifico di un'altra (es. "zinco magnesio"
// per lo ZMA) — senza questa regola, "Zinco Magnesio B6" verrebbe classificato come magnesio
// semplice invece che ZMA, perdendo i consigli specifici per quella sostanza.
function matchSupplementKey(name) {
  const n = normalizeSupplementText(name);
  if (!n) return null;
  let bestKey = null, bestLen = 0;
  for (const [key, aliases] of Object.entries(SUPPLEMENT_ALIASES)) {
    for (const alias of aliases) {
      if (alias.length > bestLen && n.includes(alias)) {
        bestKey = key; bestLen = alias.length;
      }
    }
  }
  return bestKey;
}

// Estrae una quantità numerica dal testo libero di dosaggio (mg/g/mcg/UI). Nessun numero
// riconoscibile → null: mai giudicare un dosaggio "basso/alto" su una quantità che non è stata
// davvero letta dal testo scritto dal cliente.
function parseDosage(text) {
  const n = normalizeSupplementText(text);
  const match = n.match(/(\d+(?:[.,]\d+)?)\s*(mcg|µg|mg|g|grammi|ui|iu)?/);
  if (!match) return null;
  const value = parseFloat(match[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  const unit = match[2] || 'mg';
  if (unit === 'g' || unit === 'grammi') return { mg: value * 1000, iu: null };
  if (unit === 'mcg' || unit === 'µg') return { mg: value / 1000, iu: value * 40 };
  if (unit === 'ui' || unit === 'iu') return { mg: null, iu: value };
  return { mg: value, iu: null };
}

// Ponte tra il dosaggio strutturato raccolto dalla UI (quantità + unità separate, dal form
// "🧪 Integrazione") e il testo che parseDosage sa interpretare. Solo le unità di peso (g/mg)
// hanno un equivalente numerico affidabile: "capsule", "compresse", "misurini" e "ml" non hanno un
// peso implicito senza conoscere il prodotto specifico — per queste, null invece di un peso
// indovinato (es. "2 capsule" non deve mai diventare "2mg" solo perché mg è il default del parser
// per il testo libero legacy).
const WEIGHT_DOSAGE_UNITS = new Set(['g', 'mg']);
export function composeDosageForEngine(amount, unit) {
  if (!amount || !unit || !WEIGHT_DOSAGE_UNITS.has(unit)) return null;
  return `${amount}${unit}`;
}

// I momenti fissi selezionabili nel form "🧪 Integrazione", più eventuali orari precisi (HH:MM):
// unica fonte di verità per UI e motore, come già per SUPPLEMENT_GOALS. Un integratore può avere
// più voci contemporaneamente (es. mattina + prima di dormire, per uno split in due dosi).
export const TIMING_SLOTS = [
  { id: 'mattina', label: 'Mattina' },
  { id: 'meta_mattina', label: 'Metà mattina' },
  { id: 'pre_workout', label: 'Prima dell\'allenamento' },
  { id: 'durante_workout', label: 'Durante l\'allenamento' },
  { id: 'post_workout', label: 'Dopo l\'allenamento' },
  { id: 'pranzo', label: 'Pranzo' },
  { id: 'pomeriggio', label: 'Pomeriggio' },
  { id: 'cena', label: 'Cena' },
  { id: 'prima_di_dormire', label: 'Prima di dormire' },
];
const PRECISE_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export function isPreciseTime(v) {
  return typeof v === 'string' && PRECISE_TIME_RE.test(v);
}
export function timingSlotLabel(v) {
  if (isPreciseTime(v)) return v;
  return TIMING_SLOTS.find(s => s.id === v)?.label || v;
}

// Traduce ogni slot/orario dichiarato in una fascia semantica usata dalle regole di dosaggio/
// timing sotto (che ragionano per fascia, non per singolo slot): un orario preciso viene
// classificato in base all'ora del giorno, uno slot fisso si mappa direttamente. Restituisce un
// Set (non un singolo valore) perché un integratore può avere più orari insieme.
const SLOT_TO_BUCKET = {
  mattina: 'mattina', meta_mattina: 'mattina',
  pre_workout: 'preWorkout', durante_workout: 'workout', post_workout: 'postWorkout',
  pranzo: 'pranzo', pomeriggio: 'pomeriggio', cena: 'sera', prima_di_dormire: 'notte',
};
function bucketForTimingSlots(timingSlots) {
  const buckets = new Set();
  (timingSlots || []).forEach(v => {
    if (isPreciseTime(v)) {
      const hour = parseInt(v.slice(0, 2), 10);
      if (hour >= 5 && hour < 11) buckets.add('mattina');
      else if (hour >= 11 && hour < 14) buckets.add('pranzo');
      else if (hour >= 14 && hour < 18) buckets.add('pomeriggio');
      else if (hour >= 18 && hour < 22) buckets.add('sera');
      else buckets.add('notte');
    } else if (SLOT_TO_BUCKET[v]) {
      buckets.add(SLOT_TO_BUCKET[v]);
    }
  });
  return buckets;
}

function suppMsg(bucket, id, message, basis) {
  return { bucket, id, message, basis: basis || {} };
}

// Una funzione per sostanza: ciascuna riceve la voce così com'è stata scritta dal cliente (entry)
// e il contesto già calcolato altrove nel motore (ctx: proteinPerKg dal diario, sessioni/settimana,
// peso), mai dati ricalcolati qui in modo indipendente.
const SUPPLEMENT_EVALUATORS = {
  creatina(entry, ctx, dosage) {
    const out = [];
    if (dosage?.mg != null) {
      const grams = dosage.mg / 1000;
      if (grams < 2) {
        out.push(suppMsg('miglioramento', 'creatina-dose-bassa', `Il dosaggio dichiarato (~${grams}g/giorno) è sotto il range di mantenimento più comune in letteratura (3-5g/giorno). Potresti valutare di aumentarlo, parlandone con il tuo coach.`, { grams }));
      } else if (grams > 10) {
        out.push(suppMsg('attenzione', 'creatina-dose-alta', `Il dosaggio dichiarato (~${grams}g/giorno) è sopra il range di mantenimento tipico (3-5g/giorno): generalmente non serve una dose così alta una volta saturate le riserve muscolari. Parlane con un professionista.`, { grams }));
      } else {
        out.push(suppMsg('positivo', 'creatina-dose-ok', `Il dosaggio dichiarato (~${grams}g/giorno) rientra nel range di mantenimento comunemente consigliato (3-5g/giorno).`, { grams }));
      }
    } else {
      out.push(suppMsg('consiglio', 'creatina-dose-mancante', 'Specifica il dosaggio giornaliero di creatina (es. "5g") per ricevere un riscontro più preciso.'));
    }
    const notes = normalizeSupplementText(entry.notes || '');
    if (/solo.*allenamento|giorni alterni|quando mi ricordo|non tutti i giorni|saltuari/.test(notes)) {
      out.push(suppMsg('miglioramento', 'creatina-costanza', 'La creatina agisce per saturazione progressiva: l\'assunzione quotidiana, inclusi i giorni di riposo, è generalmente più efficace di un uso saltuario.'));
    }
    out.push(suppMsg('consiglio', 'creatina-timing', 'Il momento della giornata in cui assumi la creatina incide poco sulla sua efficacia: conta soprattutto la costanza quotidiana.'));
    return out;
  },
  proteine(entry, ctx) {
    const out = [];
    if (ctx.proteinPerKg != null) {
      if (ctx.proteinPerKg < 1.6) {
        out.push(suppMsg('positivo', 'proteine-utili', `Il tuo apporto proteico dalla dieta risulta attualmente ~${ctx.proteinPerKg}g/kg, sotto il range consigliato (1.6-2.2g/kg): l'integratore proteico può aiutarti ad avvicinarti al target.`, { proteinPerKg: ctx.proteinPerKg }));
      } else {
        out.push(suppMsg('consiglio', 'proteine-gia-coperte', `Il tuo apporto proteico dalla dieta risulta già nel range consigliato (~${ctx.proteinPerKg}g/kg): l'integratore resta un completamento comodo ma probabilmente non indispensabile.`, { proteinPerKg: ctx.proteinPerKg }));
      }
    }
    out.push(suppMsg('consiglio', 'proteine-distribuzione', 'Distribuire l\'apporto proteico in più pasti nell\'arco della giornata è generalmente più efficace di una singola dose molto alta.'));
    return out;
  },
  aminoacidi(entry, ctx) {
    const out = [];
    if (ctx.proteinPerKg != null && ctx.proteinPerKg >= 1.6) {
      out.push(suppMsg('miglioramento', 'aminoacidi-ridondanti', `Con un apporto proteico già nel range consigliato (~${ctx.proteinPerKg}g/kg), gli aminoacidi ramificati/essenziali aggiungono generalmente poco. Possono essere più utili in allenamento a digiuno o quando non è possibile assumere un pasto proteico nelle ore vicine.`, { proteinPerKg: ctx.proteinPerKg }));
    } else {
      out.push(suppMsg('consiglio', 'aminoacidi-utili', 'Gli aminoacidi possono essere utili se non riesci sempre a coprire il fabbisogno proteico con l\'alimentazione, ma generalmente non sostituiscono una fonte proteica completa.'));
    }
    return out;
  },
  omega3(entry, ctx, dosage) {
    const out = [];
    if (dosage?.mg != null) {
      if (dosage.mg < 200) {
        out.push(suppMsg('miglioramento', 'omega3-dose-bassa', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) è sotto i range comunemente citati per un effetto apprezzabile (circa 250-1000mg di EPA+DHA al giorno). Parlane con il tuo coach o un professionista.`, { mg: dosage.mg }));
      } else if (dosage.mg > 3000) {
        out.push(suppMsg('attenzione', 'omega3-dose-alta', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) è piuttosto alto: dosaggi elevati di omega-3 andrebbero valutati con un professionista, soprattutto in presenza di altre terapie in corso.`, { mg: dosage.mg }));
      } else {
        out.push(suppMsg('positivo', 'omega3-dose-ok', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) rientra nei range comunemente citati in letteratura.`, { mg: dosage.mg }));
      }
    }
    out.push(suppMsg('consiglio', 'omega3-timing', 'Assumerlo durante un pasto che contiene grassi ne favorisce generalmente l\'assorbimento.'));
    return out;
  },
  vitaminaD(entry, ctx, dosage) {
    const out = [];
    const iu = dosage?.iu ?? (dosage?.mg != null ? dosage.mg * 40 : null);
    if (iu != null) {
      if (iu > 4000) {
        out.push(suppMsg('attenzione', 'vitd-dose-alta', `Il dosaggio dichiarato (~${Math.round(iu)} UI/giorno) è sopra il range di mantenimento generale (1000-2000 UI/giorno): dosaggi più alti andrebbero generalmente monitorati con un esame del sangue (25-OH-vitamina D). Parlane con il tuo medico.`, { iu }));
      } else {
        out.push(suppMsg('positivo', 'vitd-dose-ok', `Il dosaggio dichiarato (~${Math.round(iu)} UI/giorno) rientra nel range di mantenimento generale (1000-2000 UI/giorno).`, { iu }));
      }
    }
    out.push(suppMsg('consiglio', 'vitd-timing', 'La vitamina D si assorbe meglio se assunta insieme a un pasto che contiene grassi.'));
    return out;
  },
  magnesio(entry, ctx, dosage, timingBuckets) {
    const out = [];
    if (timingBuckets.has('mattina')) {
      out.push(suppMsg('miglioramento', 'magnesio-timing', 'Il magnesio viene spesso assunto la sera per un possibile supporto al rilassamento e al sonno: potresti valutare di spostarne l\'assunzione.'));
    }
    out.push(suppMsg('consiglio', 'magnesio-forma', 'Il dosaggio realmente efficace dipende anche dalla forma chimica (es. bisglicinato, citrato, ossido): un professionista può aiutarti a valutare la forma più adatta a te.'));
    return out;
  },
  elettroliti(entry, ctx) {
    const out = [];
    if (ctx.sessionsInWindow != null && ctx.sessionsInWindow < 2) {
      out.push(suppMsg('consiglio', 'elettroliti-frequenza-bassa', 'Con una frequenza di allenamento attuale piuttosto bassa, il fabbisogno di elettroliti aggiuntivi è generalmente minore rispetto a chi si allena più spesso o suda molto.', { sessionsInWindow: ctx.sessionsInWindow }));
    } else {
      out.push(suppMsg('consiglio', 'elettroliti-utili', 'Gli elettroliti possono aiutare a mantenere l\'idratazione nei giorni di allenamento intenso o con clima caldo, quando la sudorazione è maggiore.'));
    }
    return out;
  },
  caffeina(entry, ctx, dosage, timingBuckets) {
    const out = [];
    if (timingBuckets.has('sera') || timingBuckets.has('notte')) {
      out.push(suppMsg('attenzione', 'caffeina-timing-sera', 'Assumere caffeina nel tardo pomeriggio/sera può generalmente interferire con la qualità del sonno, che è a sua volta importante per il recupero: potresti valutare di anticiparne l\'assunzione.'));
    }
    if (dosage?.mg != null) {
      const perKg = roundPerKg(dosage.mg, ctx.weightKg);
      if (dosage.mg > 400) {
        out.push(suppMsg('attenzione', 'caffeina-dose-alta', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) è sopra il range comunemente considerato prudente per un adulto da tutte le fonti (caffè, tè, pre-workout: circa 400mg/giorno). Valuta con un professionista se è appropriato per te.`, { mg: dosage.mg, perKg }));
      } else if (perKg != null && perKg > 6) {
        out.push(suppMsg('attenzione', 'caffeina-dose-alta-perkg', `Il dosaggio dichiarato corrisponde a circa ${perKg}mg/kg, sopra il range comunemente citato per un adulto (3-6mg/kg). Valuta con un professionista se è appropriato per te.`, { perKg }));
      } else {
        out.push(suppMsg('positivo', 'caffeina-dose-ok', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) rientra nei range comunemente citati.`, { mg: dosage.mg }));
      }
    }
    return out;
  },
  betaAlanina(entry, ctx, dosage) {
    const out = [];
    if (dosage?.mg != null) {
      const grams = dosage.mg / 1000;
      if (grams < 2) {
        out.push(suppMsg('miglioramento', 'betaAlanina-dose-bassa', `Il dosaggio dichiarato (~${grams}g/giorno) è sotto il range comunemente usato in letteratura (3.2-6.4g/giorno) per un effetto apprezzabile sulla carnosina muscolare.`, { grams }));
      } else if (grams > 8) {
        out.push(suppMsg('attenzione', 'betaAlanina-dose-alta', `Il dosaggio dichiarato (~${grams}g/giorno) è sopra il range comunemente usato (3.2-6.4g/giorno): non offre generalmente benefici aggiuntivi e aumenta la probabilità di formicolio (parestesia).`, { grams }));
      } else {
        out.push(suppMsg('positivo', 'betaAlanina-dose-ok', `Il dosaggio dichiarato (~${grams}g/giorno) rientra nel range comunemente usato in letteratura (3.2-6.4g/giorno).`, { grams }));
      }
    }
    out.push(suppMsg('consiglio', 'betaAlanina-parestesia', 'Un formicolio temporaneo e innocuo (parestesia) è un effetto noto e dose-dipendente della beta-alanina, più comune con dosi singole elevate: dividerla in più assunzioni durante il giorno può ridurlo.'));
    return out;
  },
  glutammina(entry, ctx, dosage) {
    const out = [];
    if (dosage?.mg != null) {
      const grams = dosage.mg / 1000;
      if (grams < 3) {
        out.push(suppMsg('consiglio', 'glutammina-dose-bassa', `Il dosaggio dichiarato (~${grams}g/giorno) è sotto il range comunemente usato (5-10g/giorno).`, { grams }));
      } else if (grams > 20) {
        out.push(suppMsg('attenzione', 'glutammina-dose-alta', `Il dosaggio dichiarato (~${grams}g/giorno) è sopra il range comunemente usato (5-10g/giorno): dosaggi molto alti sono stati associati a disturbi gastrointestinali in alcuni studi.`, { grams }));
      } else {
        out.push(suppMsg('positivo', 'glutammina-dose-ok', `Il dosaggio dichiarato (~${grams}g/giorno) rientra nel range comunemente usato (5-10g/giorno).`, { grams }));
      }
    }
    out.push(suppMsg('consiglio', 'glutammina-evidenze', 'Le evidenze sul beneficio della glutammina per la crescita muscolare in persone già allenate sono deboli: può essere più rilevante come supporto intestinale/immunitario nei periodi di carico di allenamento molto elevato.'));
    return out;
  },
  zma(entry, ctx, dosage, timingBuckets) {
    const out = [];
    if (timingBuckets.has('mattina')) {
      out.push(suppMsg('miglioramento', 'zma-timing', 'Lo ZMA (zinco-magnesio-B6) viene generalmente assunto la sera, lontano dai pasti contenenti calcio: potresti valutare di spostarne l\'assunzione.'));
    }
    out.push(suppMsg('consiglio', 'zma-evidenze', 'Le evidenze su ZMA come booster ormonale o di performance sono deboli in chi non ha una carenza di zinco o magnesio: resta comunque un modo comodo per coprire il fabbisogno di questi due minerali.'));
    return out;
  },
  multivitaminico(entry) {
    return [suppMsg('consiglio', 'multivitaminico-ruolo', 'Un multivitaminico è generalmente pensato come "rete di sicurezza" nutrizionale, non come sostituto di una dieta varia: è più utile se la dieta ha lacune specifiche piuttosto che come base di partenza.')];
  },
  collagene(entry, ctx, dosage) {
    const out = [];
    if (dosage?.mg != null) {
      const grams = dosage.mg / 1000;
      if (grams < 5) {
        out.push(suppMsg('consiglio', 'collagene-dose-bassa', `Il dosaggio dichiarato (~${grams}g/giorno) è sotto il range comunemente usato negli studi su tendini/articolazioni (10-15g/giorno).`, { grams }));
      } else {
        out.push(suppMsg('positivo', 'collagene-dose-ok', `Il dosaggio dichiarato (~${grams}g/giorno) rientra nel range comunemente usato in letteratura (10-15g/giorno).`, { grams }));
      }
    }
    out.push(suppMsg('consiglio', 'collagene-vitc', 'Assumerlo insieme a una fonte di vitamina C può favorire la sintesi di collagene da parte dell\'organismo.'));
    return out;
  },
  citrullina(entry, ctx, dosage, timingBuckets) {
    const out = [];
    if (dosage?.mg != null) {
      const grams = dosage.mg / 1000;
      if (grams < 3) {
        out.push(suppMsg('miglioramento', 'citrullina-dose-bassa', `Il dosaggio dichiarato (~${grams}g/giorno) è sotto il range comunemente usato (6-8g/giorno come citrullina malato).`, { grams }));
      } else if (grams > 10) {
        out.push(suppMsg('attenzione', 'citrullina-dose-alta', `Il dosaggio dichiarato (~${grams}g/giorno) è sopra il range comunemente usato (6-8g/giorno): dosi molto alte possono aumentare il rischio di disturbi gastrointestinali senza benefici aggiuntivi.`, { grams }));
      } else {
        out.push(suppMsg('positivo', 'citrullina-dose-ok', `Il dosaggio dichiarato (~${grams}g/giorno) rientra nel range comunemente usato (6-8g/giorno).`, { grams }));
      }
    }
    if (!timingBuckets.has('preWorkout')) {
      out.push(suppMsg('consiglio', 'citrullina-timing', 'Viene generalmente assunta 30-60 minuti prima dell\'allenamento per il massimo effetto su pump e performance.'));
    }
    return out;
  },
  melatonina(entry, ctx, dosage, timingBuckets) {
    const out = [];
    if (timingBuckets.has('mattina')) {
      out.push(suppMsg('attenzione', 'melatonina-timing-mattina', 'Assumere melatonina al mattino può disallineare il ritmo circadiano invece di supportarlo: è pensata per l\'assunzione serale, generalmente 30-60 minuti prima di dormire.'));
    }
    if (dosage?.mg != null && dosage.mg > 10) {
      out.push(suppMsg('attenzione', 'melatonina-dose-alta', `Il dosaggio dichiarato (~${dosage.mg}mg) è sopra il range comunemente usato per il sonno (0.5-5mg): dosi più alte non sono generalmente più efficaci e possono aumentare la sonnolenza residua al risveglio.`, { mg: dosage.mg }));
    }
    return out;
  },
  taurina(entry, ctx, dosage) {
    const out = [];
    if (dosage?.mg != null) {
      if (dosage.mg < 500) {
        out.push(suppMsg('consiglio', 'taurina-dose-bassa', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) è sotto il range comunemente usato (1000-3000mg/giorno).`, { mg: dosage.mg }));
      } else if (dosage.mg > 6000) {
        out.push(suppMsg('attenzione', 'taurina-dose-alta', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) è sopra il range comunemente usato (1000-3000mg/giorno).`, { mg: dosage.mg }));
      } else {
        out.push(suppMsg('positivo', 'taurina-dose-ok', `Il dosaggio dichiarato (~${Math.round(dosage.mg)}mg/giorno) rientra nel range comunemente usato (1000-3000mg/giorno).`, { mg: dosage.mg }));
      }
    }
    return out;
  },
};

// Riflette quanti dati concreti hanno davvero guidato i consigli: profilo plausibile + quota di
// integratori riconosciuti + quota di dosaggi leggibili dal testo libero. Mai "alta" affidabilità
// su un'analisi fatta perlopiù di testo non riconosciuto o non interpretabile.
// Frase di riepilogo che riprende testualmente gli orari scelti dal cliente, per mostrare che il
// Coach AI li ha davvero letti — non solo salvati — seguita da un unico "remark" finale. Il remark
// resta un generico promemoria sulla costanza, tranne per le poche combinazioni sostanza+orario+
// obiettivo su cui esiste un'indicazione specifica reale (mai un'affermazione inventata su una
// combinazione non verificata).
function timingAcknowledgmentRemark(key, timingBuckets, goal) {
  if (key === 'proteine' && timingBuckets.has('postWorkout') && goal) {
    return { bucket: 'positivo', text: `Questa scelta è generalmente compatibile con il tuo obiettivo di ${supplementGoalLabel(goal).toLowerCase()}.` };
  }
  if (key === 'creatina') {
    return { bucket: 'consiglio', text: 'Ricordati di mantenerne un\'assunzione costante ogni giorno.' };
  }
  return { bucket: 'consiglio', text: 'La costanza nel seguire questo orario ogni giorno è generalmente più importante del momento esatto scelto.' };
}
function timingAcknowledgmentMessage(key, entry, timingBuckets, goal) {
  const slots = entry.timing_slots;
  if (!slots || slots.length === 0) return null;
  const label = slots.map(timingSlotLabel).join(' e ');
  const name = SUPPLEMENT_DISPLAY_NAMES[key] || entry.name;
  const remark = timingAcknowledgmentRemark(key, timingBuckets, goal);
  return suppMsg(remark.bucket, `${key}-orario-scelto`, `Hai impostato ${name} per: ${label}. ${remark.text}`, { timingSlots: slots });
}

function computeSupplementReliability({ hasProfile, recognizedCount, totalCount, parseableDosageCount }) {
  if (totalCount === 0) return null;
  if (recognizedCount === 0) return 'bassa';
  const recognizedRatio = recognizedCount / totalCount;
  const dosageRatio = parseableDosageCount / recognizedCount;
  if (hasProfile && recognizedRatio >= 0.7 && dosageRatio >= 0.5) return 'alta';
  if (recognizedRatio >= 0.4) return 'media';
  return 'bassa';
}

// Orchestratore: valuta ogni integratore dichiarato dal cliente con le regole della sostanza
// corrispondente (se riconosciuta), aggiunge sempre il disclaimer e non richiede scheda di
// allenamento né piano alimentare per funzionare — usa proteinPerKg/sessionsInWindow solo se
// disponibili, altrimenti resta comunque utile con consigli educativi generici.
export function computeSupplementAdvice({ age, gender, weightKg, supplements, proteinPerKg, sessionsInWindow }) {
  const list = (supplements || []).filter(s => s && s.name && s.name.trim());
  if (list.length === 0) return null;

  const hasProfile = inPlausibleRange(weightKg != null ? Number(weightKg) : null, 'weightKg')
    && inPlausibleRange(age != null ? Number(age) : null, 'age')
    && (gender === 'F' || gender === 'female' || gender === 'donna' || gender === 'M' || gender === 'male' || gender === 'uomo');
  const ctx = { proteinPerKg, sessionsInWindow, weightKg: weightKg != null ? Number(weightKg) : null };

  const messages = [];
  const unrecognized = [];
  let recognizedCount = 0, parseableDosageCount = 0;

  list.forEach(entry => {
    const key = matchSupplementKey(entry.name);
    if (!key || !SUPPLEMENT_EVALUATORS[key]) {
      unrecognized.push(entry.name);
      return;
    }
    recognizedCount++;
    const dosage = parseDosage(entry.dosage);
    if (dosage) parseableDosageCount++;
    const timingBuckets = bucketForTimingSlots(entry.timing_slots);
    const entryMessages = SUPPLEMENT_EVALUATORS[key](entry, ctx, dosage, timingBuckets).map(m => ({ ...m, supplement: entry.name }));
    messages.push(...entryMessages);
    const timingMsg = timingAcknowledgmentMessage(key, entry, timingBuckets, entry.goal);
    if (timingMsg) messages.push({ ...timingMsg, supplement: entry.name });
    const goalMsg = checkGoalCoherence(key, entry.goal);
    if (goalMsg) messages.push({ ...goalMsg, supplement: entry.name });
    if (entry.side_effects && entry.side_effects.trim()) {
      messages.push(suppMsg('attenzione', `${key}-effetti-segnalati`, `Hai segnalato un possibile effetto indesiderato con ${entry.name} ("${entry.side_effects.trim()}"): parlane con il tuo coach o un professionista, soprattutto se persiste.`, {}));
    }
  });

  const reliability = computeSupplementReliability({ hasProfile, recognizedCount, totalCount: list.length, parseableDosageCount });

  return {
    disclaimer: SUPPLEMENT_DISCLAIMER,
    reliability,
    positives: messages.filter(m => m.bucket === 'positivo'),
    improvements: messages.filter(m => m.bucket === 'miglioramento'),
    tips: messages.filter(m => m.bucket === 'consiglio'),
    cautions: messages.filter(m => m.bucket === 'attenzione'),
    unrecognized,
  };
}

// ---------- RACCOMANDAZIONE PROATTIVA DI INTEGRATORI ----------
// A differenza di computeSupplementAdvice (che valuta SOLO ciò che il cliente ha già dichiarato),
// questa funzione propone una lista ragionata di integratori compatibili con l'obiettivo del
// cliente, utile anche a chi non ha ancora dichiarato nulla. Stessa regola di fondo di tutto il
// file: mai un consiglio su un profilo incompleto — se mancano dati fisici plausibili o l'obiettivo
// non è confermato dal coach (stesso gate di runCoachAdvisor), nessuna raccomandazione: solo
// l'indicazione di cosa completare, mai una lista fabbricata su un obiettivo non dichiarato.
// Nessun dosaggio viene mai indicato: solo nome, perché, beneficio principale, indicazione di
// momento e note informative — la stessa scelta di design richiesta esplicitamente per questa
// funzione (mai una prescrizione).
const SUPPLEMENT_INFO = {
  creatina: {
    displayName: 'Creatina Monoidrato',
    why: 'È tra gli integratori più studiati in assoluto in ambito sportivo, con evidenze solide a supporto della sua efficacia.',
    benefit: 'Può supportare forza, potenza e prestazioni negli sport di forza e ipertrofia.',
    timing: 'Il momento della giornata in cui si assume conta poco: l\'importante è la costanza quotidiana.',
    note: null,
  },
  proteine: {
    displayName: 'Proteine del siero (Whey)',
    why: 'Può aiutare a raggiungere il fabbisogno proteico giornaliero quando l\'alimentazione da sola non è sufficiente.',
    benefit: 'Supporta il recupero muscolare e il mantenimento/sviluppo della massa magra.',
    timing: 'Generalmente utile nei pasti in cui l\'apporto proteico risulta più basso.',
    note: null,
  },
  aminoacidi: {
    displayName: 'Aminoacidi (BCAA/EAA)',
    why: 'Possono essere utili quando non è possibile assumere una fonte proteica completa nelle ore vicine all\'allenamento.',
    benefit: 'Possono contribuire al supporto della sintesi proteica muscolare.',
    timing: 'Spesso assunti durante o intorno all\'allenamento.',
    note: 'Con un apporto proteico giornaliero già adeguato, il beneficio aggiuntivo è generalmente limitato.',
  },
  omega3: {
    displayName: 'Omega-3',
    why: 'Ampiamente studiati per il loro possibile contributo al benessere generale e cardiovascolare.',
    benefit: 'Può contribuire al normale funzionamento cardiovascolare e al benessere generale.',
    timing: 'Generalmente assunti durante un pasto che contiene grassi, per favorirne l\'assorbimento.',
    note: null,
  },
  vitaminaD: {
    displayName: 'Vitamina D',
    why: 'Molte persone con bassa esposizione solare presentano livelli non ottimali.',
    benefit: 'Può essere utile soprattutto in presenza di una carenza accertata.',
    timing: 'Generalmente assunta insieme a un pasto che contiene grassi.',
    note: 'Un esame del sangue è il modo più affidabile per sapere se è davvero necessaria.',
  },
  magnesio: {
    displayName: 'Magnesio',
    why: 'Coinvolto in numerosi processi corporei, incluso il supporto alla normale funzione muscolare.',
    benefit: 'Può contribuire alla normale funzione muscolare e nervosa, e a un buon recupero.',
    timing: 'Spesso assunto la sera, per un possibile supporto anche al rilassamento.',
    note: null,
  },
  elettroliti: {
    displayName: 'Elettroliti',
    why: 'Utili per chi suda molto o si allena a lungo/frequentemente.',
    benefit: 'Possono aiutare a mantenere una buona idratazione nei giorni di allenamento intenso.',
    timing: 'Generalmente durante o subito dopo l\'allenamento.',
    note: null,
  },
  caffeina: {
    displayName: 'Caffeina',
    why: 'Uno degli integratori con le evidenze più solide per il supporto alla performance acuta.',
    benefit: 'Può contribuire a un aumento percepito di energia, concentrazione e prestazioni in allenamento.',
    timing: 'Generalmente 30-60 minuti prima dell\'allenamento; da evitare nel tardo pomeriggio/sera per non interferire col sonno.',
    note: null,
  },
  betaAlanina: {
    displayName: 'Beta-alanina',
    why: 'Studiata soprattutto per il supporto in sforzi ad alta intensità di media durata (es. serie da 1-4 minuti).',
    benefit: 'Può contribuire a ridurre la fatica muscolare percepita in allenamenti intensi.',
    timing: 'L\'assunzione quotidiana e costante conta più del momento specifico della giornata.',
    note: 'Un formicolio temporaneo e innocuo (parestesia) è un effetto noto, più comune a dosi singole elevate.',
  },
  glutammina: {
    displayName: 'Glutammina',
    why: 'Spesso considerata per il supporto intestinale/immunitario nei periodi di carico di allenamento elevato.',
    benefit: 'Le evidenze sul beneficio per la crescita muscolare in persone già allenate restano deboli.',
    timing: 'Nessuna indicazione particolare sul momento della giornata.',
    note: null,
  },
  zma: {
    displayName: 'ZMA (Zinco-Magnesio-B6)',
    why: 'Combinazione comoda per coprire il fabbisogno di zinco e magnesio.',
    benefit: 'Può contribuire alla normale funzione muscolare e al recupero, soprattutto in caso di carenze.',
    timing: 'Generalmente assunto la sera, lontano dai pasti contenenti calcio.',
    note: 'Le evidenze come booster ormonale o di performance sono deboli in chi non ha una carenza reale.',
  },
  multivitaminico: {
    displayName: 'Multivitaminico',
    why: 'Pensato come "rete di sicurezza" nutrizionale per coprire eventuali lacune della dieta.',
    benefit: 'Può contribuire al normale apporto di vitamine e minerali essenziali.',
    timing: 'Generalmente assunto durante un pasto.',
    note: 'Non sostituisce una dieta varia ed equilibrata.',
  },
  collagene: {
    displayName: 'Collagene',
    why: 'Studiato soprattutto per il supporto a tendini, articolazioni e pelle.',
    benefit: 'Può contribuire al supporto della salute di tendini e articolazioni.',
    timing: 'Spesso assunto insieme a una fonte di vitamina C, per favorirne la sintesi nell\'organismo.',
    note: null,
  },
  citrullina: {
    displayName: 'Citrullina Malato',
    why: 'Studiata per il supporto al flusso sanguigno e alla performance in allenamento.',
    benefit: 'Può contribuire a una riduzione della fatica percepita e a un miglior "pump" muscolare.',
    timing: 'Generalmente 30-60 minuti prima dell\'allenamento.',
    note: null,
  },
  melatonina: {
    displayName: 'Melatonina',
    why: 'Studiata per il supporto all\'addormentamento, utile per chi ha difficoltà a dormire bene.',
    benefit: 'Può contribuire a ridurre il tempo di addormentamento e a migliorare la qualità del sonno, importante per il recupero.',
    timing: 'Generalmente 30-60 minuti prima di dormire, mai al mattino.',
    note: null,
  },
  taurina: {
    displayName: 'Taurina',
    why: 'Spesso studiata in combinazione con la caffeina per il supporto alla performance.',
    benefit: 'Può contribuire al supporto della performance e dell\'idratazione cellulare.',
    timing: 'Nessuna indicazione particolare sul momento della giornata.',
    note: null,
  },
};

// La fase nutrizionale (bulk/cut/mantenimento, già confermata dal coach altrove nell'app) è
// l'unico segnale di obiettivo affidabile e già esistente sul profilo: nessun campo "obiettivo
// generale" separato da chiedere di nuovo al cliente. "mantenimento" non ha un proprio elenco in
// SUPPLEMENT_GOAL_RELEVANCE (nessuna sostanza è specificamente per il mantenimento): usa lo stesso
// elenco di "benessere", la scelta più sensata in assenza di un obiettivo di performance/massa/
// dimagrimento specifico.
const FASE_TO_GOAL = { bulk: 'massa', cut: 'dimagrimento', mantenimento: 'mantenimento' };
function candidatesForGoal(goal) {
  const lookupGoal = goal === 'mantenimento' ? 'benessere' : goal;
  return Object.entries(SUPPLEMENT_GOAL_RELEVANCE)
    .filter(([, goals]) => goals.includes(lookupGoal))
    .map(([key]) => key);
}
// Sostanze pensate per sforzi intensi/frequenti: proporle a chi si allena molto poco (o niente)
// sarebbe un consiglio non coerente col profilo reale, non solo "non necessario".
const HIGH_INTENSITY_SPECIFIC = new Set(['betaAlanina', 'citrullina', 'caffeina']);
const LOW_FREQUENCY_THRESHOLD = 2; // sessioni/settimana, stessa soglia già usata per gli elettroliti in SUPPLEMENT_EVALUATORS

// ---------- ANALISI DELL'ALIMENTAZIONE REALMENTE REGISTRATA ----------
// I consigli sugli integratori devono riflettere ciò che il cliente mangia DAVVERO (diario
// alimentare), mai la sola presenza o assenza di un piano nutrizionale assegnato dal coach: un
// cliente può registrare i pasti in autonomia senza che il coach gli abbia mai assegnato un target,
// e in quel caso il motore deve comunque poter commentare i dati reali. Se non risulta alcun pasto
// registrato nella finestra, degrada a hasData: false — mai un giudizio su dati inesistenti.
const CARB_RANGE_G_PER_KG = [3, 6]; // range informativo per chi si allena regolarmente
const FAT_RANGE_G_PER_KG = [0.8, 1.2]; // soglia minima comunemente citata per la salute ormonale
const KCAL_STATUS_MARGIN = 150; // stessa soglia già usata da runCoachAdvisor per deficit/surplus/mantenimento

export function analyzeLoggedNutrition({ avgKcal, avgProtein, avgCarbs, avgFat, daysLogged, weightKg, tdee, calorieTarget }) {
  if (!daysLogged) return { hasData: false };

  const weight = inPlausibleRange(weightKg != null ? Number(weightKg) : null, 'weightKg') ? Number(weightKg) : null;
  const proteinPerKg = roundPerKg(avgProtein, weight);
  const carbsPerKg = roundPerKg(avgCarbs, weight);
  const fatPerKg = roundPerKg(avgFat, weight);

  const target = calorieTarget ?? tdee ?? null;
  let calorieStatus = null;
  if (avgKcal != null && target != null) {
    calorieStatus = Math.abs(avgKcal - target) <= KCAL_STATUS_MARGIN ? 'mantenimento' : avgKcal > target ? 'surplus' : 'deficit';
  }

  const messages = [];
  if (avgKcal != null) {
    if (target != null) {
      const diff = Math.round(avgKcal - target);
      messages.push({
        id: 'kcal-vs-target', severity: calorieStatus === 'mantenimento' ? 'info' : 'action',
        message: calorieStatus === 'mantenimento'
          ? `In media assumi ${avgKcal} kcal al giorno, in linea con il target stimato (${target} kcal).`
          : diff > 0
            ? `In media assumi ${avgKcal} kcal al giorno, circa ${diff} sopra il target stimato (${target} kcal).`
            : `In media assumi ${avgKcal} kcal al giorno, circa ${Math.abs(diff)} sotto il target stimato (${target} kcal).`,
        basis: { avgKcal, target, diff },
      });
    } else {
      messages.push({ id: 'kcal-senza-target', severity: 'info', message: `In media assumi ${avgKcal} kcal al giorno.`, basis: { avgKcal } });
    }
  }

  const proteinLevel = classifyPerKg(proteinPerKg, PROTEIN_RANGE_G_PER_KG);
  if (proteinLevel) {
    messages.push({
      id: `proteine-${proteinLevel}`, severity: proteinLevel === 'basso' ? 'action' : 'info',
      message: proteinLevel === 'adeguato'
        ? `L'apporto proteico (~${proteinPerKg} g/kg) è adeguato al tuo obiettivo.`
        : proteinLevel === 'basso'
          ? `L'apporto proteico (~${proteinPerKg} g/kg) è sotto il range consigliato (${PROTEIN_RANGE_G_PER_KG[0]}-${PROTEIN_RANGE_G_PER_KG[1]} g/kg).`
          : `L'apporto proteico (~${proteinPerKg} g/kg) è sopra il range tipicamente consigliato (${PROTEIN_RANGE_G_PER_KG[0]}-${PROTEIN_RANGE_G_PER_KG[1]} g/kg): probabilmente non è necessario aumentarlo ulteriormente.`,
      basis: { proteinPerKg },
    });
  }

  const carbsLevel = classifyPerKg(carbsPerKg, CARB_RANGE_G_PER_KG);
  if (carbsLevel === 'basso') {
    messages.push({ id: 'carboidrati-bassi', severity: 'info', message: `I carboidrati (~${carbsPerKg} g/kg) risultano leggermente bassi per sostenere gli allenamenti.`, basis: { carbsPerKg } });
  } else if (carbsLevel === 'adeguato') {
    messages.push({ id: 'carboidrati-adeguati', severity: 'info', message: `I carboidrati (~${carbsPerKg} g/kg) sono nella norma per sostenere gli allenamenti.`, basis: { carbsPerKg } });
  }

  const fatLevel = classifyPerKg(fatPerKg, FAT_RANGE_G_PER_KG);
  if (fatLevel === 'basso') {
    messages.push({ id: 'grassi-bassi', severity: 'info', message: `I grassi (~${fatPerKg} g/kg) sono sotto la soglia minima comunemente consigliata (${FAT_RANGE_G_PER_KG[0]} g/kg).`, basis: { fatPerKg } });
  }

  return { hasData: true, avgKcal, avgProtein, avgCarbs, avgFat, daysLogged, proteinPerKg, carbsPerKg, fatPerKg, calorieStatus, messages };
}

export function recommendSupplements({ profile, weightKg, heightCm, age, gender, leanMassKg, sessionsInWindow, avgKcal, avgProtein, avgCarbs, avgFat, daysLogged, tdee, calorieTarget, existingSupplements }) {
  const missingRequiredFields = computeMissingRequiredFields({ weightKg, heightCm, age, gender, activityLevel: profile?.activity_level, leanMassKg });
  const goalConfirmed = !!profile?.ai_goal_confirmed_at;
  const goal = FASE_TO_GOAL[profile?.fase] || null;
  const needsGoalConfirmation = !goalConfirmed || !goal;

  if (missingRequiredFields.length > 0 || needsGoalConfirmation) {
    return { needsProfileData: true, missingRequiredFields, needsGoalConfirmation, disclaimer: SUPPLEMENT_DISCLAIMER };
  }

  const existing = (existingSupplements || []).filter(s => s && s.name && s.name.trim());
  const existingKeys = new Set(existing.map(s => matchSupplementKey(s.name)).filter(Boolean));
  const nutrition = analyzeLoggedNutrition({ avgKcal, avgProtein, avgCarbs, avgFat, daysLogged, weightKg, tdee, calorieTarget });

  let candidateKeys = candidatesForGoal(goal).filter(k => !existingKeys.has(k));
  if (sessionsInWindow != null && sessionsInWindow < LOW_FREQUENCY_THRESHOLD) {
    candidateKeys = candidateKeys.filter(k => !HIGH_INTENSITY_SPECIFIC.has(k));
  }
  // Le proteine sono l'unico integratore, tra quelli candidati, la cui necessità dipende
  // direttamente da un macro misurabile nel diario: se l'apporto reale è già nel range
  // consigliato, la nota lo dichiara esplicitamente "probabilmente non necessaria" invece di
  // presentarla come se servisse sempre — senza però nasconderla, resta comunque pertinente
  // all'obiettivo. Senza dati alimentari reali la nota di default (informativa, mai allarmistica)
  // resta invariata: mai inventare un giudizio su un diario vuoto.
  const recommendations = candidateKeys.filter(k => SUPPLEMENT_INFO[k]).map(key => {
    const item = { key, ...SUPPLEMENT_INFO[key] };
    if (key === 'proteine' && nutrition.hasData && nutrition.proteinPerKg != null) {
      item.note = nutrition.proteinPerKg >= PROTEIN_RANGE_G_PER_KG[0]
        ? `Il tuo apporto proteico dalla dieta registrata risulta già adeguato (~${nutrition.proteinPerKg} g/kg): un integratore proteico resta un'opzione pratica ma probabilmente non necessaria.`
        : `Il tuo apporto proteico dalla dieta registrata è di circa ${nutrition.proteinPerKg} g/kg, sotto il range consigliato: un integratore proteico può essere un'opzione pratica per colmare il divario, senza sostituire gli alimenti.`;
    }
    return item;
  });

  // Integratori già dichiarati e pertinenti all'obiettivo di fase: mai riproposti come nuovo
  // consiglio (esclusi sopra da candidateKeys). Nota: qui non si afferma se l'obiettivo che il
  // cliente ha assegnato A QUEL SINGOLO integratore (campo "goal" della dichiarazione, indipendente
  // dalla fase generale) sia coerente o meno — quel giudizio specifico spetta solo a
  // checkGoalCoherence dentro computeSupplementAdvice, per evitare che i due motori si contraddicano
  // mostrando due verdetti diversi sullo stesso integratore nella stessa schermata.
  const alreadyTaking = [...existingKeys]
    .filter(k => (SUPPLEMENT_GOAL_RELEVANCE[k] || []).includes(goal === 'mantenimento' ? 'benessere' : goal) && SUPPLEMENT_INFO[k])
    .map(key => ({ key, ...SUPPLEMENT_INFO[key] }));

  return {
    needsProfileData: false,
    goal, goalLabel: supplementGoalLabel(goal),
    recommendations, alreadyTaking,
    nutritionSummary: nutrition.hasData ? nutrition : null,
    disclaimer: SUPPLEMENT_DISCLAIMER,
  };
}

// Orchestratore: applica il doppio gate (obiettivo confermato + coerente col trend osservato)
// prima di restituire consigli numerici. Se il gate non passa, needsGoalConfirmation: true e
// nessun consiglio — mai un numero generato su un obiettivo non dichiarato o incoerente.
// Deriva età/peso/altezza/massa magra dall'ultima misurazione disponibile: unico punto in cui
// questo calcolo avviene, riusato sia da runCoachAdvisor sia da qualunque altro modulo (es. i
// consigli integrazione) che debba conoscere questi valori senza ricalcolarli in modo indipendente
// e potenzialmente divergente.
export function resolveVitals({ profile, measurements }) {
  const latestMeasurement = [...(measurements || [])].sort((a, b) => new Date(b.date) - new Date(a.date))[0] || {};
  const age = profile?.birth_date ? Math.floor((Date.now() - new Date(profile.birth_date).getTime()) / (365.25 * 86400000)) : null;
  const weightKg = latestMeasurement.weight != null ? Number(latestMeasurement.weight) : null;
  const heightCm = latestMeasurement.height != null ? Number(latestMeasurement.height) : null;
  const leanMassKg = latestMeasurement.lean_mass != null ? Number(latestMeasurement.lean_mass) : null;
  return { age, weightKg, heightCm, leanMassKg, gender: profile?.gender ?? null };
}

export function runCoachAdvisor({ profile, measurements, foodLogRows, workoutSessions, checkIns, activeWorkout, windowDays = 28 }) {
  const { age, weightKg, heightCm, leanMassKg, gender } = resolveVitals({ profile, measurements });

  const bmrResult = estimateBMR({ weightKg, heightCm, age, gender, leanMassKg });
  const tdee = bmrResult ? estimateTDEE(bmrResult.bmr, profile?.activity_level) : null;

  const weightTrend = computeWeightTrend(measurements, windowDays);
  const intake = computeLoggedIntakeAverages(foodLogRows, windowDays);
  const impliedBalance = weightTrend ? estimateImpliedBalance(weightTrend.kgPerWeek) : null;
  const loggingReliability = assessLoggingReliability({
    impliedBalance, avgLoggedKcal: intake.avgKcal, tdee, daysLogged: intake.daysLogged, totalWindowDays: windowDays,
  });

  const trainingLoad = computeTrainingLoad(workoutSessions, windowDays);
  const sessionsPlanned = activeWorkout?.frequency ? Math.round((activeWorkout.frequency * windowDays) / 7) : null;
  const adherenceScore = computeAdherenceScore({
    foodDaysLogged: intake.daysLogged, totalDays: windowDays,
    sessionsCompleted: trainingLoad.sessionsInWindow, sessionsPlanned,
  });
  const recoveryScore = computeRecoveryScore(checkIns, 14);

  let loadVsIntakeFlag = null;
  if (trainingLoad.sessionsInWindow >= 4 && intake.avgKcal != null && tdee != null) {
    loadVsIntakeFlag = intake.avgKcal < tdee - 200 ? 'carico_alto_intake_basso'
      : intake.avgKcal > tdee + 500 ? 'intake_alto_carico_basso'
      : 'bilanciato';
  }

  const goalConfirmed = !!profile?.ai_goal_confirmed_at;
  const trendConflictsWithFase = weightTrend && profile?.fase && (
    (profile.fase === 'cut' && weightTrend.direction === 'salita' && weightTrend.kgPerWeek > 0.3) ||
    (profile.fase === 'bulk' && weightTrend.direction === 'discesa' && weightTrend.kgPerWeek < -0.3)
  );
  const needsGoalConfirmation = !goalConfirmed || trendConflictsWithFase;

  const status = tdee == null || intake.avgKcal == null ? null
    : intake.avgKcal > tdee + 150 ? 'surplus'
    : intake.avgKcal < tdee - 150 ? 'deficit'
    : 'mantenimento';

  const recommendations = needsGoalConfirmation ? [] : generateRecommendations({
    fase: profile.fase, weightTrend, tdee, avgLoggedKcal: intake.avgKcal,
    weightKg, avgLoggedProtein: intake.avgProtein, trainingLoad, loggingReliability,
  });

  const calorieTarget = estimateCalorieTarget(tdee, profile?.fase);
  const missingRequiredFields = computeMissingRequiredFields({
    weightKg, heightCm, age, gender, activityLevel: profile?.activity_level, leanMassKg,
  });

  return {
    bmr: bmrResult?.bmr ?? null, bmrFormula: bmrResult?.formula ?? null, tdee, calorieTarget,
    weightTrend, intake, loggingReliability, status,
    scores: { adherence: adherenceScore, recovery: recoveryScore, loadVsIntake: loadVsIntakeFlag },
    trainingLoad, recommendations,
    needsGoalConfirmation, trendConflictsWithFase, missingRequiredFields,
  };
}
