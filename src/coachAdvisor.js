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
const WEEKLY_PROTEIN_MARGIN = 0.85; // sotto l'85% del target proteico: da correggere
export function assessWeeklyDietReport({ avgKcal, avgProtein, daysLogged, targetKcal, targetProtein }) {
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
  if (targetProtein != null && avgProtein != null && avgProtein < targetProtein * WEEKLY_PROTEIN_MARGIN) {
    messages.push({
      id: 'proteine-basse', severity: 'action',
      message: `Proteine medie (${avgProtein}g) sotto il target (${targetProtein}g): aggiungi una fonte proteica nei prossimi pasti.`,
      basis: { avgProtein, targetProtein },
    });
  }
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
    const perKg = Math.round((avgLoggedProtein / weightKg) * 100) / 100;
    if (perKg < PROTEIN_RANGE_G_PER_KG[0]) {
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

// Orchestratore: applica il doppio gate (obiettivo confermato + coerente col trend osservato)
// prima di restituire consigli numerici. Se il gate non passa, needsGoalConfirmation: true e
// nessun consiglio — mai un numero generato su un obiettivo non dichiarato o incoerente.
export function runCoachAdvisor({ profile, measurements, foodLogRows, workoutSessions, checkIns, activeWorkout, windowDays = 28 }) {
  const latestMeasurement = [...(measurements || [])].sort((a, b) => new Date(b.date) - new Date(a.date))[0] || {};
  const age = profile?.birth_date ? Math.floor((Date.now() - new Date(profile.birth_date).getTime()) / (365.25 * 86400000)) : null;
  const weightKg = latestMeasurement.weight != null ? Number(latestMeasurement.weight) : null;
  const heightCm = latestMeasurement.height != null ? Number(latestMeasurement.height) : null;
  const leanMassKg = latestMeasurement.lean_mass != null ? Number(latestMeasurement.lean_mass) : null;

  const bmrResult = estimateBMR({ weightKg, heightCm, age, gender: profile?.gender, leanMassKg });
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
    weightKg, heightCm, age, gender: profile?.gender, activityLevel: profile?.activity_level, leanMassKg,
  });

  return {
    bmr: bmrResult?.bmr ?? null, bmrFormula: bmrResult?.formula ?? null, tdee, calorieTarget,
    weightTrend, intake, loggingReliability, status,
    scores: { adherence: adherenceScore, recovery: recoveryScore, loadVsIntake: loadVsIntakeFlag },
    trainingLoad, recommendations,
    needsGoalConfirmation, trendConflictsWithFase, missingRequiredFields,
  };
}
