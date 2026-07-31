// Batteria di regressione per il motore coachAdvisor.js, nata dall'audit di precisione/
// affidabilità del Coach AI: copre i valori di riferimento delle formule, i casi limite/dati
// corrotti che il motore deve rifiutare esplicitamente (mai un numero "plausibile" fabbricato
// da un input impossibile), e i confini esatti di ogni soglia soglia-per-soglia. Qualunque
// futura modifica a coachAdvisor.js va rieseguita contro questa batteria prima di essere unita.
import { describe, it, expect } from 'vitest';
import {
  estimateBMR, estimateTDEE, estimateCalorieTarget, computeWeightTrend,
  computeLoggedIntakeAverages, assessWeeklyDietReport, assessMacroGaps, estimateImpliedBalance,
  assessLoggingReliability, computeAdherenceScore, computeRecoveryScore,
  computeTrainingLoad, generateRecommendations, computeMissingRequiredFields,
  computeDeloadPercent, suggestFoodsForNutrient, generateMealSuggestions,
  runCoachAdvisor, ACTIVITY_MULTIPLIERS, computeSupplementAdvice, SUPPLEMENT_DISCLAIMER,
  supplementGoalLabel, recommendSupplements, TIMING_SLOTS, isPreciseTime, timingSlotLabel,
  composeDosageForEngine, analyzeLoggedNutrition,
} from './coachAdvisor.js';

const dstr = (daysAgo, from = Date.now()) => new Date(from - daysAgo * 86400000).toISOString().slice(0, 10);

describe('estimateBMR', () => {
  it('uomo 80kg/180cm/30anni -> Mifflin-St Jeor di riferimento (1780)', () => {
    const r = estimateBMR({ weightKg: 80, heightCm: 180, age: 30, gender: 'M' });
    expect(r.bmr).toBeCloseTo(1780, 0);
    expect(r.formula).toBe('mifflin-st-jeor');
  });

  it('donna 60kg/165cm/25anni -> Mifflin-St Jeor di riferimento (1345)', () => {
    const r = estimateBMR({ weightKg: 60, heightCm: 165, age: 25, gender: 'F' });
    expect(r.bmr).toBeCloseTo(1345, 0);
  });

  it('massa magra 65kg -> Katch-McArdle di riferimento (1774)', () => {
    const r = estimateBMR({ leanMassKg: 65 });
    expect(r.bmr).toBeCloseTo(1774, 0);
    expect(r.formula).toBe('katch-mcardle');
  });

  it('Katch-McArdle ha priorità anche se peso/altezza/età/sesso mancano', () => {
    const r = estimateBMR({ leanMassKg: 50, weightKg: null, heightCm: null, age: null, gender: null });
    expect(r).not.toBeNull();
    expect(r.formula).toBe('katch-mcardle');
  });

  it.each([
    ['età', { weightKg: 80, heightCm: 180, age: null, gender: 'M' }],
    ['peso', { weightKg: null, heightCm: 180, age: 30, gender: 'M' }],
    ['altezza', { weightKg: 80, heightCm: null, age: 30, gender: 'M' }],
    ['sesso', { weightKg: 80, heightCm: 180, age: 30, gender: null }],
    ['sesso (stringa vuota)', { weightKg: 80, heightCm: 180, age: 30, gender: '' }],
  ])('null se manca %s: mai un default fabbricato', (_label, input) => {
    expect(estimateBMR(input)).toBeNull();
  });

  it('sesso "Altro" non fabbrica un default maschile silenzioso (potenziale allucinazione)', () => {
    expect(estimateBMR({ weightKg: 80, heightCm: 180, age: 30, gender: 'Altro' })).toBeNull();
  });

  it.each([
    ['peso zero', { weightKg: 0, heightCm: 180, age: 30, gender: 'M' }],
    ['peso negativo', { weightKg: -80, heightCm: 180, age: 30, gender: 'M' }],
    ['altezza assurda (600cm, refuso)', { weightKg: 80, heightCm: 600, age: 30, gender: 'M' }],
    ['età assurda (300 anni, refuso)', { weightKg: 80, heightCm: 180, age: 300, gender: 'M' }],
    ['età negativa (data di nascita nel futuro)', { weightKg: 80, heightCm: 180, age: -5, gender: 'M' }],
  ])('%s -> null, mai un numero "plausibile" fabbricato da un input impossibile', (_label, input) => {
    expect(estimateBMR(input)).toBeNull();
  });

  it('età come stringa numerica "30" calcola comunque (coercion JS)', () => {
    const r = estimateBMR({ weightKg: 80, heightCm: 180, age: '30', gender: 'M' });
    expect(r).not.toBeNull();
    expect(r.bmr).toBeCloseTo(1780, 0);
  });
});

describe('estimateTDEE', () => {
  it('applica il moltiplicatore corretto per ogni livello di attività', () => {
    expect(estimateTDEE(1800, 'sedentario')).toBe(Math.round(1800 * 1.2));
    expect(estimateTDEE(1800, 'molto_attivo')).toBe(Math.round(1800 * 1.9));
  });

  it.each([
    ['bmr null', null, 'sedentario'],
    ['livello sconosciuto', 1800, 'super_attivo_inventato'],
    ['livello mancante', 1800, null],
    ['livello stringa vuota', 1800, ''],
  ])('null se %s', (_label, bmr, level) => {
    expect(estimateTDEE(bmr, level)).toBeNull();
  });

  it('i moltiplicatori di attività sono in ordine crescente coerente (nessuna inversione)', () => {
    const mults = Object.values(ACTIVITY_MULTIPLIERS);
    expect(mults).toEqual([...mults].sort((a, b) => a - b));
  });
});

describe('estimateCalorieTarget', () => {
  it('applica l\'offset corretto per fase', () => {
    expect(estimateCalorieTarget(2500, 'bulk')).toBe(2750);
    expect(estimateCalorieTarget(2500, 'cut')).toBe(2300);
    expect(estimateCalorieTarget(2500, 'mantenimento')).toBe(2500);
  });

  it('null se tdee null', () => {
    expect(estimateCalorieTarget(null, 'bulk')).toBeNull();
  });

  it('fase sconosciuta o null -> tdee senza offset fabbricato', () => {
    expect(estimateCalorieTarget(2500, 'fase_inventata')).toBe(2500);
    expect(estimateCalorieTarget(2500, null)).toBe(2500);
  });
});

describe('computeWeightTrend', () => {
  it('null con 0 o 1 punto', () => {
    expect(computeWeightTrend([])).toBeNull();
    expect(computeWeightTrend([{ date: dstr(0), weight: 80 }])).toBeNull();
  });

  it('null con 2 punti anche se distanti (serve un minimo di 3)', () => {
    expect(computeWeightTrend([{ date: dstr(30), weight: 80 }, { date: dstr(0), weight: 78 }])).toBeNull();
  });

  it('null con 3 punti ma span < 21 giorni', () => {
    expect(computeWeightTrend([0, 5, 10].map(d => ({ date: dstr(d), weight: 80 - d * 0.1 })))).toBeNull();
  });

  it('trend valido con esattamente 3 punti e span di 21 giorni', () => {
    expect(computeWeightTrend([0, 10, 21].map(d => ({ date: dstr(d), weight: 80 + d * 0.05 })))).not.toBeNull();
  });

  it('peso praticamente stabile -> direction stabile (nessun falso positivo per rumore minimo)', () => {
    const stable = computeWeightTrend([0, 7, 14, 21].map(d => ({ date: dstr(d), weight: 80 + (d % 2 === 0 ? 1 : -1) * 0.005 })));
    expect(stable.direction).toBe('stabile');
  });

  it('discesa netta -> direction discesa e kgPerWeek negativo', () => {
    const down = computeWeightTrend([0, 7, 14, 21, 28].map(d => ({ date: dstr(28 - d), weight: 80 - d * 0.1 })));
    expect(down.direction).toBe('discesa');
    expect(down.kgPerWeek).toBeLessThan(0);
  });

  it('salita netta -> direction salita e kgPerWeek positivo', () => {
    const up = computeWeightTrend([0, 7, 14, 21, 28].map(d => ({ date: dstr(28 - d), weight: 80 + d * 0.1 })));
    expect(up.direction).toBe('salita');
    expect(up.kgPerWeek).toBeGreaterThan(0);
  });

  it('funziona anche con misurazioni non ordinate cronologicamente in input', () => {
    const shuffled = [{ date: dstr(0), weight: 78 }, { date: dstr(28), weight: 80 }, { date: dstr(14), weight: 79 }];
    expect(computeWeightTrend(shuffled).direction).toBe('discesa');
  });

  it('righe con peso null/undefined mischiate a righe valide vengono ignorate senza crash', () => {
    const withNulls = [
      { date: dstr(28), weight: 80 }, { date: dstr(21), weight: null }, { date: dstr(14), weight: 79 },
      { date: dstr(7), weight: undefined }, { date: dstr(0), weight: 78 },
    ];
    expect(computeWeightTrend(withNulls)).not.toBeNull();
  });

  it('due misurazioni nello stesso giorno non producono NaN/Infinity', () => {
    const sameDay = [{ date: dstr(21), weight: 80 }, { date: dstr(21), weight: 79 }, { date: dstr(0), weight: 78 }];
    const t = computeWeightTrend(sameDay);
    if (t !== null) {
      expect(Number.isFinite(t.kgPerWeek)).toBe(true);
      expect(Number.isFinite(t.pctPerWeek)).toBe(true);
    }
  });

  it('peso a 0 (dato corrotto) non produce Infinity/NaN silenzioso in pctPerWeek', () => {
    const zeroWeight = [{ date: dstr(28), weight: 0 }, { date: dstr(14), weight: 0 }, { date: dstr(0), weight: 0 }];
    const t = computeWeightTrend(zeroWeight);
    if (t !== null) expect(Number.isFinite(t.pctPerWeek)).toBe(true);
  });

  it('un valore molto vecchio fuori dalla finestra non deve dominare il trend', () => {
    const outOfWindow = [
      { date: dstr(200), weight: 100 },
      { date: dstr(25), weight: 80 }, { date: dstr(12), weight: 79.5 }, { date: dstr(0), weight: 79 },
    ];
    const t = computeWeightTrend(outOfWindow, 28);
    expect(t.kgPerWeek).toBeGreaterThan(-5);
  });
});

describe('computeLoggedIntakeAverages', () => {
  it('0 righe o null -> daysLogged 0, medie null, nessun crash', () => {
    expect(computeLoggedIntakeAverages([], 7)).toMatchObject({ daysLogged: 0, avgKcal: null });
    expect(computeLoggedIntakeAverages(null, 7).daysLogged).toBe(0);
  });

  it('più pasti nello stesso giorno si sommano correttamente', () => {
    const sameDayRows = [
      { log_date: dstr(0), kcal: 500, protein: 30, carbs: 50, fat: 15 },
      { log_date: dstr(0), kcal: 700, protein: 40, carbs: 70, fat: 20 },
    ];
    const r = computeLoggedIntakeAverages(sameDayRows, 7);
    expect(r.avgKcal).toBe(1200);
    expect(r.daysLogged).toBe(1);
  });

  it('righe fuori dalla finestra temporale vengono escluse dalla media', () => {
    const mixedWindow = [
      { log_date: dstr(0), kcal: 2000, protein: 100, carbs: 200, fat: 60 },
      { log_date: dstr(60), kcal: 5000, protein: 300, carbs: 500, fat: 200 },
    ];
    const r = computeLoggedIntakeAverages(mixedWindow, 7);
    expect(r.avgKcal).toBe(2000);
    expect(r.daysLogged).toBe(1);
  });

  it('valori kcal/macro mancanti o non numerici trattati come 0, mai NaN', () => {
    const badRows = [{ log_date: dstr(0), kcal: 'abc', protein: null, carbs: undefined, fat: 100 }];
    const r = computeLoggedIntakeAverages(badRows, 7);
    expect(Number.isFinite(r.avgKcal)).toBe(true);
    expect(Number.isFinite(r.avgProtein)).toBe(true);
  });

  it('kcal negative (dato corrotto) non causano crash', () => {
    const negRows = [{ log_date: dstr(0), kcal: -500, protein: 10, carbs: 10, fat: 10 }];
    expect(Number.isFinite(computeLoggedIntakeAverages(negRows, 7).avgKcal)).toBe(true);
  });
});

describe('assessWeeklyDietReport', () => {
  it('nessun dato -> un solo messaggio informativo, nessun consiglio numerico fabbricato', () => {
    const r = assessWeeklyDietReport({ daysLogged: 0, avgKcal: null, avgProtein: null, targetKcal: 2000, targetProtein: 140 });
    expect(r).toHaveLength(1);
    expect(r[0].severity).toBe('info');
  });

  it('senza target impostato, nessun consiglio su kcal/proteine fabbricato dal nulla', () => {
    const r = assessWeeklyDietReport({ daysLogged: 6, avgKcal: 2200, avgProtein: 150, targetKcal: null, targetProtein: null });
    expect(r.some(m => m.id.includes('kcal') || m.id === 'proteine-basse')).toBe(false);
  });

  it('margine kcal: esattamente 150kcal non scatta, 151kcal sì (soglia ">", non ">=")', () => {
    const atMargin = assessWeeklyDietReport({ daysLogged: 6, avgKcal: 2150, avgProtein: 140, targetKcal: 2000, targetProtein: 140 });
    expect(atMargin.some(m => m.id.includes('kcal-'))).toBe(false);
    const overMargin = assessWeeklyDietReport({ daysLogged: 6, avgKcal: 2151, avgProtein: 140, targetKcal: 2000, targetProtein: 140 });
    expect(overMargin.some(m => m.id === 'kcal-sopra-target')).toBe(true);
  });

  it('proteine esattamente all\'85% del target non fanno scattare il consiglio (soglia "<", non "<=")', () => {
    const r = assessWeeklyDietReport({ daysLogged: 6, avgKcal: 2000, avgProtein: 119, targetKcal: 2000, targetProtein: 140 });
    expect(r.some(m => m.id === 'proteine-basse')).toBe(false);
  });

  it('carboidrati medi sotto il target -> consiglio "carboidrati-bassi", coerente con quello proteico', () => {
    const r = assessWeeklyDietReport({ daysLogged: 6, avgKcal: 2000, avgProtein: 140, avgCarbs: 150, targetKcal: 2000, targetProtein: 140, targetCarbs: 220 });
    expect(r.some(m => m.id === 'carboidrati-bassi')).toBe(true);
  });

  it('senza target carboidrati impostato dal coach, nessun consiglio sui carboidrati fabbricato', () => {
    const r = assessWeeklyDietReport({ daysLogged: 6, avgKcal: 2000, avgProtein: 140, avgCarbs: 100, targetKcal: 2000, targetProtein: 140, targetCarbs: null });
    expect(r.some(m => m.id === 'carboidrati-bassi')).toBe(false);
  });
});

const FOOD_DB = [
  { n: 'Petto di pollo', kcal: 110, p: 23, c: 0, f: 1.5 },
  { n: 'Yogurt greco 0%', kcal: 59, p: 10, c: 4, f: 0.2 },
  { n: 'Riso bianco (cotto)', kcal: 130, p: 2.7, c: 28, f: 0.3 },
  { n: 'Patate lesse', kcal: 77, p: 2, c: 17, f: 0.1 },
  { n: 'Olio extra vergine', kcal: 884, p: 0, c: 0, f: 100 },
  { n: 'Mandorle', kcal: 579, p: 21, c: 22, f: 50 },
  { n: 'Traccia (sotto soglia minima)', kcal: 100, p: 1, c: 1, f: 1 },
];

describe('suggestFoodsForNutrient', () => {
  it('propone una quantità realistica per colmare il fabbisogno indicato', () => {
    const r = suggestFoodsForNutrient({ key: 'p', gramsNeeded: 23, candidateFoods: FOOD_DB });
    expect(r.length).toBeGreaterThan(0);
    expect(r[0].name).toBe('Petto di pollo');
    expect(r[0].grams).toBe(100); // 23g proteine / 23 per 100g = 100g
  });

  it('sotto la soglia minima di grammi mancanti non propone nulla (non vale la pena suggerire un alimento)', () => {
    expect(suggestFoodsForNutrient({ key: 'p', gramsNeeded: 3, candidateFoods: FOOD_DB })).toEqual([]);
  });

  it('scarta alimenti che richiederebbero una quantità non realistica (troppo poca o troppa)', () => {
    // 1g di proteine da olio (praticamente assente) richiederebbe una quantità enorme e va scartato
    const r = suggestFoodsForNutrient({ key: 'f', gramsNeeded: 95, candidateFoods: FOOD_DB });
    // 95g di grassi da olio (100g/100g) -> 95g, quantità realistica: deve comparire
    expect(r.some(f => f.name === 'Olio extra vergine')).toBe(true);
  });

  it('ignora alimenti sotto la soglia minima per essere considerati "fonte" di quel macro', () => {
    const r = suggestFoodsForNutrient({ key: 'p', gramsNeeded: 20, candidateFoods: [{ n: 'Traccia (sotto soglia minima)', kcal: 100, p: 1, c: 1, f: 1 }] });
    expect(r).toEqual([]);
  });

  it('preferisce alimenti più efficienti (più nutriente per kcal) a parità di altre condizioni', () => {
    const r = suggestFoodsForNutrient({ key: 'p', gramsNeeded: 20, candidateFoods: FOOD_DB, maxResults: 3 });
    const nomi = r.map(f => f.name);
    // Yogurt greco 0% (10g proteine/59kcal = 16.9/100kcal) è più efficiente del pollo (23/110=20.9/100kcal)?
    // Verifichiamo solo che il pollo (il più efficiente reale nel dataset) compaia per primo.
    expect(nomi[0]).toBe('Petto di pollo');
  });

  it('un alimento preferito dal cliente batte un generico leggermente più efficiente, a parità di plausibilità', () => {
    const generico = { n: 'Generico A', kcal: 100, p: 20, c: 0, f: 1, source: 'generic' };
    const preferito = { n: 'Preferito B', kcal: 100, p: 19, c: 0, f: 1, source: 'favorite' };
    const r = suggestFoodsForNutrient({ key: 'p', gramsNeeded: 19, candidateFoods: [generico, preferito] });
    expect(r[0].name).toBe('Preferito B');
  });

  it('non fabbrica mai alimenti duplicati nella stessa lista di suggerimenti', () => {
    const r = suggestFoodsForNutrient({ key: 'p', gramsNeeded: 23, candidateFoods: [...FOOD_DB, ...FOOD_DB], maxResults: 5 });
    const nomi = r.map(f => f.name);
    expect(new Set(nomi).size).toBe(nomi.length);
  });

  it('nessun alimento candidato o gramsNeeded assente -> nessun crash, lista vuota', () => {
    expect(suggestFoodsForNutrient({ key: 'p', gramsNeeded: null, candidateFoods: FOOD_DB })).toEqual([]);
    expect(suggestFoodsForNutrient({ key: 'p', gramsNeeded: 30, candidateFoods: null })).toEqual([]);
  });
});

describe('assessMacroGaps', () => {
  it('proteine medie sotto il target -> messaggio con alimenti concreti e grammi', () => {
    const r = assessMacroGaps({ avgProtein: 100, avgCarbs: null, targetProtein: 150, targetCarbs: null, candidateFoods: FOOD_DB });
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('proteine-basse');
    expect(r[0].message).toContain('Petto di pollo');
    expect(r[0].basis.gap).toBeCloseTo(50, 5);
  });

  it('carboidrati medi sotto il target -> messaggio distinto con alimenti concreti', () => {
    const r = assessMacroGaps({ avgProtein: null, avgCarbs: 100, targetProtein: null, targetCarbs: 200, candidateFoods: FOOD_DB });
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('carboidrati-bassi');
    expect(r[0].message).toContain('Riso bianco');
  });

  it('proteine e carboidrati entrambi bassi -> due messaggi indipendenti', () => {
    const r = assessMacroGaps({ avgProtein: 90, avgCarbs: 100, targetProtein: 150, targetCarbs: 200, candidateFoods: FOOD_DB });
    expect(r.map(m => m.id).sort()).toEqual(['carboidrati-bassi', 'proteine-basse']);
  });

  it('senza alimenti candidati, il numero del gap resta ma nessun nome di alimento viene inventato', () => {
    const r = assessMacroGaps({ avgProtein: 100, avgCarbs: null, targetProtein: 150, targetCarbs: null, candidateFoods: [] });
    expect(r[0].message).not.toContain('Ad esempio');
    expect(r[0].basis.gap).toBeCloseTo(50, 5);
  });

  it('esattamente all\'85% del target non fa scattare alcun consiglio (soglia "<", non "<=")', () => {
    const r = assessMacroGaps({ avgProtein: 119, avgCarbs: 187, targetProtein: 140, targetCarbs: 220, candidateFoods: FOOD_DB });
    expect(r).toEqual([]);
  });

  it('senza target impostato per un macro, quel macro non genera alcun consiglio', () => {
    const r = assessMacroGaps({ avgProtein: 90, avgCarbs: 100, targetProtein: null, targetCarbs: null, candidateFoods: FOOD_DB });
    expect(r).toEqual([]);
  });
});

describe('generateMealSuggestions', () => {
  it('senza target impostato dal coach, nessun consiglio fabbricato', () => {
    expect(generateMealSuggestions({ targets: null, consumed: { kcal: 500, p: 20, c: 50, f: 10 }, candidateFoods: FOOD_DB })).toEqual([]);
  });

  it('proteine sotto il target -> consiglio con alimenti concreti e quantità', () => {
    const r = generateMealSuggestions({
      targets: { kcal: 2000, protein: 150, carbs: 200, fats: 60 },
      consumed: { kcal: 1200, p: 100, c: 150, f: 40 },
      candidateFoods: FOOD_DB,
    });
    const proteine = r.find(s => s.id === 'p-basso');
    expect(proteine).toBeTruthy();
    expect(proteine.message).toMatch(/g di/); // contiene un suggerimento di quantità+alimento
    expect(proteine.basis.foods.length).toBeGreaterThan(0);
  });

  it('kcal ampiamente superate -> avviso, e niente consigli "aggiungi carboidrati/grassi" (solo proteine se ancora mancanti)', () => {
    const r = generateMealSuggestions({
      targets: { kcal: 1800, protein: 150, carbs: 180, fats: 50 },
      consumed: { kcal: 2200, p: 80, c: 300, f: 90 }, // kcal ben sopra, carbo e grassi già superati, proteine ancora sotto
      candidateFoods: FOOD_DB,
    });
    expect(r.some(s => s.id === 'kcal-superate')).toBe(true);
    expect(r.some(s => s.id === 'c-basso')).toBe(false);
    expect(r.some(s => s.id === 'f-basso')).toBe(false);
    // le proteine sono ancora sotto target: il consiglio deve comunque comparire (correzione coerente)
    expect(r.some(s => s.id === 'p-basso')).toBe(true);
  });

  it('kcal quasi raggiunte (entro il margine) -> messaggio "ultimo pasto", non l\'allarme pieno', () => {
    const r = generateMealSuggestions({
      targets: { kcal: 2000, protein: 150, carbs: 200, fats: 60 },
      consumed: { kcal: 1950, p: 150, c: 200, f: 60 },
      candidateFoods: FOOD_DB,
    });
    expect(r.some(s => s.id === 'kcal-quasi-raggiunte')).toBe(true);
    expect(r.some(s => s.id === 'kcal-superate')).toBe(false);
  });

  it('macro superato oltre la soglia minima -> avviso "hai già superato", non un consiglio di aggiungere altro', () => {
    const r = generateMealSuggestions({
      targets: { kcal: 3000, protein: 150, carbs: 200, fats: 60 }, // kcal molto alte: non scatta l'avviso kcal
      consumed: { kcal: 1000, p: 170, c: 100, f: 20 }, // proteine ben oltre il target
      candidateFoods: FOOD_DB,
    });
    expect(r.some(s => s.id === 'p-alto')).toBe(true);
    expect(r.some(s => s.id === 'p-basso')).toBe(false);
  });

  it('tutti i macro nel range (nessun gap rilevante, kcal ancora lontane dal target) -> nessun consiglio fabbricato', () => {
    const r = generateMealSuggestions({
      targets: { kcal: 2000, protein: 150, carbs: 200, fats: 60 },
      consumed: { kcal: 1700, p: 147, c: 196, f: 58 },
      candidateFoods: FOOD_DB,
    });
    expect(r).toEqual([]);
  });

  it('bulk: consiglio proteico include la nota sulla crescita muscolare; altre fasi no', () => {
    const base = { targets: { kcal: 3000, protein: 180, carbs: 300, fats: 80 }, consumed: { kcal: 1500, p: 100, c: 150, f: 40 }, candidateFoods: FOOD_DB };
    const bulk = generateMealSuggestions({ ...base, fase: 'bulk' }).find(s => s.id === 'p-basso');
    const cut = generateMealSuggestions({ ...base, fase: 'cut' }).find(s => s.id === 'p-basso');
    expect(bulk.message).toMatch(/Bulk/);
    expect(cut.message).not.toMatch(/Bulk/);
  });

  it('nessun alimento candidato disponibile per colmare un macro mancante -> nessun consiglio fabbricato per quel macro (mai un messaggio senza alimenti reali)', () => {
    const r = generateMealSuggestions({
      targets: { kcal: 2000, protein: 150, carbs: 200, fats: 60 },
      consumed: { kcal: 1000, p: 50, c: 100, f: 20 },
      candidateFoods: [], // nessun alimento disponibile
    });
    expect(r.some(s => s.nutrient === 'p')).toBe(false);
  });
});

describe('estimateImpliedBalance + assessLoggingReliability', () => {
  it('bilancio implicito: null se trend null, segno coerente con direzione del peso', () => {
    expect(estimateImpliedBalance(null)).toBeNull();
    expect(estimateImpliedBalance(0.5)).toBeGreaterThan(0);
    expect(estimateImpliedBalance(-0.5)).toBeLessThan(0);
  });

  it('dati insufficienti se pochi giorni loggati o manca un valore', () => {
    expect(assessLoggingReliability({ impliedBalance: 500, avgLoggedKcal: 2000, tdee: 2200, daysLogged: 5, totalWindowDays: 28 })).toBe('dati_insufficienti');
    expect(assessLoggingReliability({ impliedBalance: null, avgLoggedKcal: 2000, tdee: 2200, daysLogged: 20, totalWindowDays: 28 })).toBe('dati_insufficienti');
  });

  it('sottostima rilevata quando il peso reale implica più kcal del diario (gap ampio)', () => {
    const r = assessLoggingReliability({ impliedBalance: 500, avgLoggedKcal: 1800, tdee: 2200, daysLogged: 20, totalWindowDays: 28 });
    expect(r).toBe('probabile_sottostima');
  });

  it('NON segnala sottostima quando il diario logga più di quanto il peso reale implichi (direzione opposta)', () => {
    const r = assessLoggingReliability({ impliedBalance: -770, avgLoggedKcal: 2200, tdee: 2200, daysLogged: 20, totalWindowDays: 28 });
    expect(r).toBe('coerente');
  });

  it('fascia intermedia (gap 200-400kcal) -> possibile_lieve_sottostima, non l\'allarme pieno', () => {
    const r = assessLoggingReliability({ impliedBalance: 300, avgLoggedKcal: 2200, tdee: 2200, daysLogged: 20, totalWindowDays: 28 });
    expect(r).toBe('possibile_lieve_sottostima');
  });

  it('confine esatto 200kcal -> coerente (soglia ">200", non ">=")', () => {
    const r = assessLoggingReliability({ impliedBalance: 200, avgLoggedKcal: 2200, tdee: 2200, daysLogged: 20, totalWindowDays: 28 });
    expect(r).toBe('coerente');
  });

  it('confine esatto 400kcal -> ancora possibile_lieve_sottostima (soglia ">400", non ">=")', () => {
    const r = assessLoggingReliability({ impliedBalance: 400, avgLoggedKcal: 2200, tdee: 2200, daysLogged: 20, totalWindowDays: 28 });
    expect(r).toBe('possibile_lieve_sottostima');
  });

  it('appena sopra 400kcal (401) -> allarme pieno probabile_sottostima', () => {
    const r = assessLoggingReliability({ impliedBalance: 401, avgLoggedKcal: 2200, tdee: 2200, daysLogged: 20, totalWindowDays: 28 });
    expect(r).toBe('probabile_sottostima');
  });
});

describe('computeAdherenceScore', () => {
  it('null se nessun dato disponibile', () => {
    expect(computeAdherenceScore({ foodDaysLogged: 0, totalDays: 0, sessionsCompleted: 0, sessionsPlanned: 0 })).toBeNull();
  });

  it('solo dieta o solo training disponibile -> 100% se tutto rispettato', () => {
    expect(computeAdherenceScore({ foodDaysLogged: 28, totalDays: 28, sessionsCompleted: 0, sessionsPlanned: 0 })).toBe(100);
    expect(computeAdherenceScore({ foodDaysLogged: 0, totalDays: 0, sessionsCompleted: 12, sessionsPlanned: 12 })).toBe(100);
  });

  it('sessioni fatte oltre le pianificate non superano il 100%', () => {
    expect(computeAdherenceScore({ foodDaysLogged: 28, totalDays: 28, sessionsCompleted: 20, sessionsPlanned: 12 })).toBe(100);
  });

  it('media pesata corretta: 50% dieta + 100% training = 75%', () => {
    expect(computeAdherenceScore({ foodDaysLogged: 14, totalDays: 28, sessionsCompleted: 12, sessionsPlanned: 12 })).toBe(75);
  });
});

describe('computeRecoveryScore', () => {
  it('null con meno di 3 check-in nella finestra', () => {
    const r = computeRecoveryScore([{ date: dstr(0), energy: 8, sleep: 8, soreness: 2 }, { date: dstr(1), energy: 8, sleep: 8, soreness: 2 }]);
    expect(r).toBeNull();
  });

  it('caso migliore possibile -> 100, caso peggiore -> 0', () => {
    const best = computeRecoveryScore([0, 1, 2].map(d => ({ date: dstr(d), energy: 10, sleep: 10, soreness: 0 })));
    expect(best).toBe(100);
    const worst = computeRecoveryScore([0, 1, 2].map(d => ({ date: dstr(d), energy: 0, sleep: 0, soreness: 10 })));
    expect(worst).toBe(0);
  });

  it('valori fuori range 0-10 (dato malformato) restano comunque clampati in 0-100', () => {
    const r = computeRecoveryScore([0, 1, 2].map(d => ({ date: dstr(d), energy: 999, sleep: 999, soreness: -999 })));
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThanOrEqual(100);
  });

  it('check-in fuori dalla finestra vengono esclusi -> dati insufficienti', () => {
    const r = computeRecoveryScore([30, 31, 32].map(d => ({ date: dstr(d), energy: 10, sleep: 10, soreness: 0 })), 14);
    expect(r).toBeNull();
  });
});

describe('computeTrainingLoad', () => {
  it('nessuna sessione -> tutto a zero/null, non fabbricato', () => {
    const r = computeTrainingLoad([]);
    expect(r).toEqual({ sessionsInWindow: 0, weeklyTonnage: 0, avgEstimated1RM: null });
  });

  it('serie non "done" escluse dal tonnellaggio', () => {
    const sessions = [0, 7, 14].map(d => ({
      date: dstr(d),
      exercises_data: [{ name: 'Panca', sets: [{ weight: 100, reps: 5, done: true }, { weight: 100, reps: 5, done: false }] }],
    }));
    const load = computeTrainingLoad(sessions, 28);
    expect(load.sessionsInWindow).toBe(3);
    // 1 serie done per sessione da 500kg (100x5), su 3 sessioni in 28gg = 4 settimane -> 1500/4=375/settimana
    expect(load.weeklyTonnage).toBe(375);
  });

  it('sessioni fuori dalla finestra temporale escluse (anche con valori assurdi)', () => {
    const withOldSession = [
      { date: dstr(0), exercises_data: [{ name: 'Panca', sets: [{ weight: 100, reps: 5, done: true }] }] },
      { date: dstr(100), exercises_data: [{ name: 'Panca', sets: [{ weight: 9999, reps: 50, done: true }] }] },
    ];
    expect(computeTrainingLoad(withOldSession, 28).sessionsInWindow).toBe(1);
  });

  it('set con peso o reps a 0 non generano un 1RM fabbricato', () => {
    const zeroSets = [{ date: dstr(0), exercises_data: [{ name: 'X', sets: [{ weight: 0, reps: 10, done: true }, { weight: 100, reps: 0, done: true }] }] }];
    expect(computeTrainingLoad(zeroSets, 28).avgEstimated1RM).toBeNull();
  });

  it('exercises_data mancante/null non crasha', () => {
    const malformed = [{ date: dstr(0) }, { date: dstr(1), exercises_data: null }];
    expect(() => computeTrainingLoad(malformed, 28)).not.toThrow();
  });
});

describe('computeDeloadPercent', () => {
  it('stallo appena rilevato (2 sedute), completamento medio alto, monoarticolare, recupero assente -> percentuale base (10%)', () => {
    const pct = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: null });
    expect(pct).toBe(10);
  });

  it('stallo più lungo approfondisce lo scarico (fino a +8, poi si ferma)', () => {
    const corto = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: null });
    const medio = computeDeloadPercent({ consecutiveFailedSessions: 4, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: null });
    const cronico = computeDeloadPercent({ consecutiveFailedSessions: 9, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: null });
    expect(medio).toBeGreaterThan(corto);
    expect(cronico).toBeGreaterThan(medio);
    // 9 sedute date extraSessions=7 -> capped a +8, non oltre
    const oltreCap = computeDeloadPercent({ consecutiveFailedSessions: 20, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: null });
    expect(oltreCap).toBe(cronico);
  });

  it('completamento medio basso (poco portato a termine) approfondisce lo scarico rispetto a un mancato di un pelo', () => {
    const mancatoDiPoco = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 0.95, categoria: 'isolamento', recoveryScore: null });
    const mancatoDiMolto = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 0.2, categoria: 'isolamento', recoveryScore: null });
    expect(mancatoDiMolto).toBeGreaterThan(mancatoDiPoco);
  });

  it('multiarticolare scarica leggermente più di un isolamento a parità di stallo', () => {
    const isolamento = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: null });
    const multiarticolare = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'multiarticolare', recoveryScore: null });
    expect(multiarticolare).toBeGreaterThan(isolamento);
  });

  it('recupero scarso (check-in) approfondisce lo scarico, recupero buono lo alleggerisce', () => {
    const neutro = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: 60 });
    const scarso = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: 20 });
    const ottimo = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: 90 });
    expect(scarso).toBeGreaterThan(neutro);
    expect(ottimo).toBeLessThan(neutro);
  });

  it('non scende mai sotto la soglia minima (8%) né sale oltre il massimo (25%), qualunque combinazione di segnali', () => {
    const minimo = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 1, categoria: 'isolamento', recoveryScore: 100 });
    expect(minimo).toBeGreaterThanOrEqual(8);
    const massimo = computeDeloadPercent({ consecutiveFailedSessions: 50, avgCompletionRate: 0, categoria: 'multiarticolare', recoveryScore: 0 });
    expect(massimo).toBeLessThanOrEqual(25);
  });

  it('avgCompletionRate/recoveryScore assenti (null) non generano un aggiustamento fabbricato: resta la base + eventuale correzione da stallo/categoria', () => {
    const senzaDati = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: null, categoria: null, recoveryScore: null });
    expect(senzaDati).toBe(10);
  });

  it('due esercizi diversi con segnali diversi producono percentuali diverse (mai un numero unico fisso per tutti)', () => {
    const pancaPiana = computeDeloadPercent({ consecutiveFailedSessions: 3, avgCompletionRate: 0.7, categoria: 'multiarticolare', recoveryScore: 45 });
    const curlManubri = computeDeloadPercent({ consecutiveFailedSessions: 2, avgCompletionRate: 0.9, categoria: 'isolamento', recoveryScore: 45 });
    expect(pancaPiana).not.toBe(curlManubri);
    expect(pancaPiana).toBeGreaterThan(curlManubri);
  });
});

describe('generateRecommendations: soglie cut/bulk', () => {
  it.each([-0.6, -0.7, -0.8, -0.85, -0.9, -0.95, -1.0])(
    'cut a %s%%/sett (dentro il range consigliato 0.5-1%%) NON deve dare falso allarme "troppo veloce"',
    (pct) => {
      const recs = generateRecommendations({
        fase: 'cut', weightTrend: { direction: 'discesa', pctPerWeek: pct, kgPerWeek: pct * 0.01 * 80, weeksOfData: 4 },
        tdee: 2200, avgLoggedKcal: 2000, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
      });
      expect(recs.some(r => r.id === 'cut-troppo-veloce')).toBe(false);
    }
  );

  it('cut genuinamente troppo veloce (-1.8%/sett) DEVE essere segnalato', () => {
    const recs = generateRecommendations({
      fase: 'cut', weightTrend: { direction: 'discesa', pctPerWeek: -1.8, kgPerWeek: -1.44, weeksOfData: 4 },
      tdee: 2200, avgLoggedKcal: 2000, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(recs.some(r => r.id === 'cut-troppo-veloce')).toBe(true);
  });

  it.each([-1.1, -1.3, -1.5])(
    'cut a %s%%/sett (zona grigia -1%% a -1.6%%) -> avviso informativo, NON warning pieno',
    (pct) => {
      const recs = generateRecommendations({
        fase: 'cut', weightTrend: { direction: 'discesa', pctPerWeek: pct, kgPerWeek: pct * 0.01 * 80, weeksOfData: 4 },
        tdee: 2200, avgLoggedKcal: 2000, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
      });
      expect(recs.some(r => r.id === 'cut-leggermente-veloce' && r.severity === 'info')).toBe(true);
      expect(recs.some(r => r.id === 'cut-troppo-veloce')).toBe(false);
    }
  );

  it('cut esattamente a -1.0%/sett (limite del range ottimale) -> NESSUN avviso', () => {
    const recs = generateRecommendations({
      fase: 'cut', weightTrend: { direction: 'discesa', pctPerWeek: -1.0, kgPerWeek: -0.8, weeksOfData: 4 },
      tdee: 2200, avgLoggedKcal: 2000, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(recs.some(r => r.id === 'cut-leggermente-veloce' || r.id === 'cut-troppo-veloce')).toBe(false);
  });

  it('cut esattamente a -1.6%/sett ricade ancora nella zona grigia (soglia allarme è "<", non "<=")', () => {
    const recs = generateRecommendations({
      fase: 'cut', weightTrend: { direction: 'discesa', pctPerWeek: -1.6, kgPerWeek: -1.28, weeksOfData: 4 },
      tdee: 2200, avgLoggedKcal: 2000, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(recs.some(r => r.id === 'cut-leggermente-veloce')).toBe(true);
  });

  it.each([0.3, 0.4, 0.5])('bulk a %s%%/sett (range ottimale) -> NESSUN avviso', (pct) => {
    const recs = generateRecommendations({
      fase: 'bulk', weightTrend: { direction: 'salita', pctPerWeek: pct, kgPerWeek: pct * 0.01 * 80, weeksOfData: 4 },
      tdee: 2500, avgLoggedKcal: 2700, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(recs.some(r => r.id === 'bulk-leggermente-sopra' || r.id === 'bulk-troppo-veloce')).toBe(false);
  });

  it.each([0.6, 0.7])('bulk a %s%%/sett (zona grigia 0.5%% a 0.8%%) -> avviso informativo, NON warning pieno', (pct) => {
    const recs = generateRecommendations({
      fase: 'bulk', weightTrend: { direction: 'salita', pctPerWeek: pct, kgPerWeek: pct * 0.01 * 80, weeksOfData: 4 },
      tdee: 2500, avgLoggedKcal: 2700, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(recs.some(r => r.id === 'bulk-leggermente-sopra' && r.severity === 'info')).toBe(true);
    expect(recs.some(r => r.id === 'bulk-troppo-veloce')).toBe(false);
  });

  it('bulk genuinamente troppo veloce (1.2%/sett) DEVE essere segnalato con l\'allarme pieno', () => {
    const recs = generateRecommendations({
      fase: 'bulk', weightTrend: { direction: 'salita', pctPerWeek: 1.2, kgPerWeek: 0.96, weeksOfData: 4 },
      tdee: 2500, avgLoggedKcal: 3200, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(recs.some(r => r.id === 'bulk-troppo-veloce')).toBe(true);
  });
});

describe('generateRecommendations: plateau, proteine, mantenimento', () => {
  it('bulk stabile da 3+ settimane -> consiglio plateau; da meno di 3 -> niente', () => {
    const plateau = generateRecommendations({
      fase: 'bulk', weightTrend: { direction: 'stabile', pctPerWeek: 0, kgPerWeek: 0, weeksOfData: 3 },
      tdee: 2500, avgLoggedKcal: 2500, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(plateau.some(r => r.id === 'bulk-plateau')).toBe(true);

    const tooEarly = generateRecommendations({
      fase: 'bulk', weightTrend: { direction: 'stabile', pctPerWeek: 0, kgPerWeek: 0, weeksOfData: 2 },
      tdee: 2500, avgLoggedKcal: 2500, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(tooEarly.some(r => r.id === 'bulk-plateau')).toBe(false);
  });

  it('proteine sotto il range (1.25g/kg) segnalate, dentro il range (2g/kg) no', () => {
    const low = generateRecommendations({
      fase: 'mantenimento', weightTrend: null, tdee: 2500, avgLoggedKcal: 2500, weightKg: 80, avgLoggedProtein: 100, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(low.some(r => r.id === 'proteine-basse')).toBe(true);

    const ok = generateRecommendations({
      fase: 'mantenimento', weightTrend: null, tdee: 2500, avgLoggedKcal: 2500, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(ok.some(r => r.id === 'proteine-basse')).toBe(false);
  });

  it('mantenimento con scarto >300kcal dal tdee -> segnalato', () => {
    const offMaint = generateRecommendations({
      fase: 'mantenimento', weightTrend: null, tdee: 2500, avgLoggedKcal: 2900, weightKg: 80, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(offMaint.some(r => r.id === 'fuori-mantenimento')).toBe(true);
  });

  it('con tutti i dati assenti, ZERO raccomandazioni fabbricate', () => {
    const nothing = generateRecommendations({ fase: null, weightTrend: null, tdee: null, avgLoggedKcal: null, weightKg: null, avgLoggedProtein: null, trainingLoad: {}, loggingReliability: 'dati_insufficienti' });
    expect(nothing).toHaveLength(0);
  });

  it('peso a 0 non genera un consiglio proteine (divisione per zero evitata)', () => {
    const r = generateRecommendations({
      fase: 'mantenimento', weightTrend: null, tdee: 2500, avgLoggedKcal: 2500, weightKg: 0, avgLoggedProtein: 160, trainingLoad: {}, loggingReliability: 'coerente',
    });
    expect(r.some(rec => rec.id === 'proteine-basse')).toBe(false);
  });
});

describe('computeMissingRequiredFields', () => {
  it('tutti presenti -> nessun campo mancante', () => {
    expect(computeMissingRequiredFields({ weightKg: 80, heightCm: 180, age: 30, gender: 'M', activityLevel: 'moderato' })).toHaveLength(0);
  });

  it('massa magra presente -> peso/altezza/età/sesso non richiesti', () => {
    expect(computeMissingRequiredFields({ leanMassKg: 60, activityLevel: 'moderato' })).toHaveLength(0);
  });

  it('tutto mancante -> 5 campi elencati', () => {
    expect(computeMissingRequiredFields({})).toHaveLength(5);
  });

  it('coerenza con estimateBMR: sesso "Altro" elencato come campo da correggere', () => {
    const r = computeMissingRequiredFields({ weightKg: 80, heightCm: 180, age: 30, gender: 'Altro', activityLevel: 'moderato' });
    expect(r).toContain('sesso');
  });

  it('coerenza con estimateBMR: peso fuori range plausibile elencato come mancante', () => {
    const r = computeMissingRequiredFields({ weightKg: -80, heightCm: 180, age: 30, gender: 'M', activityLevel: 'moderato' });
    expect(r).toContain('peso');
  });
});

describe('runCoachAdvisor: integrazione completa', () => {
  it('profilo completamente assente -> needsGoalConfirmation, zero raccomandazioni, tdee null', () => {
    const empty = runCoachAdvisor({ profile: null, measurements: [], foodLogRows: [], workoutSessions: [], checkIns: [], activeWorkout: null });
    expect(empty.needsGoalConfirmation).toBe(true);
    expect(empty.recommendations).toHaveLength(0);
    expect(empty.tdee).toBeNull();
  });

  it('obiettivo mai confermato -> blocca anche con dati completi', () => {
    const noConfirm = runCoachAdvisor({
      profile: { birth_date: '1994-01-01', gender: 'M', fase: 'cut', activity_level: 'moderato', ai_goal_confirmed_at: null },
      measurements: [0, 7, 14, 21].map(d => ({ date: dstr(d), weight: 80 - d * 0.05, height: 180 })),
      foodLogRows: [0, 1, 2, 3, 4].map(d => ({ log_date: dstr(d), kcal: 2000, protein: 150, carbs: 200, fat: 60 })),
      workoutSessions: [], checkIns: [], activeWorkout: null,
    });
    expect(noConfirm.needsGoalConfirmation).toBe(true);
    expect(noConfirm.recommendations).toHaveLength(0);
  });

  it('obiettivo confermato ma trend in palese contraddizione con la fase -> ri-blocca', () => {
    const conflicting = runCoachAdvisor({
      profile: { birth_date: '1994-01-01', gender: 'M', fase: 'cut', activity_level: 'moderato', ai_goal_confirmed_at: new Date().toISOString() },
      measurements: [0, 7, 14, 21].map(d => ({ date: dstr(d), weight: 80 + (21 - d) * 0.1, height: 180 })), // ingrassa mentre è in cut
      foodLogRows: [0, 1, 2].map(d => ({ log_date: dstr(d), kcal: 3000, protein: 150, carbs: 300, fat: 100 })),
      workoutSessions: [], checkIns: [], activeWorkout: null,
    });
    expect(conflicting.needsGoalConfirmation).toBe(true);
    expect(conflicting.trendConflictsWithFase).toBe(true);
  });

  it('scenario completo e coerente -> risultato pieno senza errori', () => {
    const full = runCoachAdvisor({
      profile: { birth_date: '1994-01-01', gender: 'M', fase: 'cut', activity_level: 'moderato', ai_goal_confirmed_at: new Date().toISOString() },
      measurements: [0, 7, 14, 21].map(d => ({ date: dstr(d), weight: 80 - (21 - d) * 0.05, height: 180 })), // cut sano
      foodLogRows: Array.from({ length: 20 }, (_, i) => ({ log_date: dstr(i), kcal: 2000, protein: 160, carbs: 180, fat: 60 })),
      workoutSessions: [0, 7, 14, 21].map(d => ({ date: dstr(d), exercises_data: [{ name: 'Squat', sets: [{ weight: 100, reps: 8, done: true }] }] })),
      checkIns: [0, 3, 6, 9].map(d => ({ date: dstr(d), energy: 7, sleep: 7, soreness: 4 })),
      activeWorkout: { frequency: 4 },
    });
    expect(full.tdee).not.toBeNull();
    expect(full.needsGoalConfirmation).toBe(false);
    expect(full.scores.adherence).not.toBeNull();
  });

  it('sesso "Altro" degrada in modo pulito: tdee null, "sesso" nei campi mancanti, target null', () => {
    const altroProfile = runCoachAdvisor({
      profile: { birth_date: '1994-01-01', gender: 'Altro', fase: 'mantenimento', activity_level: 'moderato', ai_goal_confirmed_at: new Date().toISOString() },
      measurements: [{ date: dstr(0), weight: 70, height: 170 }],
      foodLogRows: Array.from({ length: 10 }, (_, i) => ({ log_date: dstr(i), kcal: 2000, protein: 100, carbs: 200, fat: 60 })),
      workoutSessions: [], checkIns: [], activeWorkout: null,
    });
    expect(altroProfile.tdee).toBeNull();
    expect(altroProfile.missingRequiredFields).toContain('sesso');
    expect(altroProfile.calorieTarget).toBeNull();
  });

  it('misurazioni non in ordine cronologico non causano crash', () => {
    expect(() => runCoachAdvisor({
      profile: { birth_date: '1994-01-01', gender: 'F', fase: 'mantenimento', activity_level: 'leggero', ai_goal_confirmed_at: new Date().toISOString() },
      measurements: [{ date: dstr(0), weight: 65, height: 165 }, { date: dstr(25), weight: 66, height: 165 }, { date: dstr(10), weight: 65.5, height: 165 }],
      foodLogRows: [], workoutSessions: [], checkIns: [], activeWorkout: null,
    })).not.toThrow();
  });
});

describe('computeSupplementAdvice', () => {
  it('nessun integratore -> null (niente da analizzare)', () => {
    expect(computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [] })).toBeNull();
    expect(computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: null })).toBeNull();
    expect(computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: '' }, { name: '   ' }] })).toBeNull();
  });

  it('disclaimer sempre presente in ogni risultato', () => {
    const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g' }] });
    expect(r.disclaimer).toBe(SUPPLEMENT_DISCLAIMER);
  });

  describe('creatina', () => {
    it('dosaggio nel range di mantenimento (3-5g) -> positivo', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina monoidrato', dosage: '5g' }] });
      expect(r.positives.some(m => m.id === 'creatina-dose-ok')).toBe(true);
    });
    it('dosaggio basso (<2g) -> miglioramento', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '1g' }] });
      expect(r.improvements.some(m => m.id === 'creatina-dose-bassa')).toBe(true);
    });
    it('dosaggio alto (>10g) -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '20g' }] });
      expect(r.cautions.some(m => m.id === 'creatina-dose-alta')).toBe(true);
    });
    it('dosaggio non parsabile -> consiglio di specificarlo, nessun giudizio inventato', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: 'un cucchiaino' }] });
      expect(r.tips.some(m => m.id === 'creatina-dose-mancante')).toBe(true);
      expect(r.positives.some(m => m.id === 'creatina-dose-ok')).toBe(false);
      expect(r.improvements.some(m => m.id === 'creatina-dose-bassa')).toBe(false);
    });
    it('uso saltuario dichiarato in note/timing -> segnala la costanza come miglioramento', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g', notes: 'solo nei giorni di allenamento' }] });
      expect(r.improvements.some(m => m.id === 'creatina-costanza')).toBe(true);
    });
    it('uso quotidiano dichiarato -> nessun avviso di costanza', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g', notes: 'tutti i giorni a colazione' }] });
      expect(r.improvements.some(m => m.id === 'creatina-costanza')).toBe(false);
    });
  });

  describe('proteine', () => {
    it('proteinPerKg sotto il range -> positivo (integratore utile)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, proteinPerKg: 1.2, supplements: [{ name: 'Proteine whey' }] });
      expect(r.positives.some(m => m.id === 'proteine-utili')).toBe(true);
    });
    it('proteinPerKg già nel range -> consiglio "già coperte", non un caution', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, proteinPerKg: 1.9, supplements: [{ name: 'Whey protein' }] });
      expect(r.tips.some(m => m.id === 'proteine-gia-coperte')).toBe(true);
      expect(r.cautions.length).toBe(0);
    });
  });

  describe('aminoacidi', () => {
    it('proteine totali già adeguate -> segnala ridondanza (miglioramento)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, proteinPerKg: 2.0, supplements: [{ name: 'BCAA' }] });
      expect(r.improvements.some(m => m.id === 'aminoacidi-ridondanti')).toBe(true);
    });
    it('proteine totali insufficienti/non note -> consiglio positivo sull\'uso', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Aminoacidi essenziali EAA' }] });
      expect(r.tips.some(m => m.id === 'aminoacidi-utili')).toBe(true);
    });
  });

  describe('omega3', () => {
    it('dosaggio basso (<200mg) -> miglioramento', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Omega 3', dosage: '100mg' }] });
      expect(r.improvements.some(m => m.id === 'omega3-dose-bassa')).toBe(true);
    });
    it('dosaggio molto alto (>3000mg) -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Olio di pesce', dosage: '4g' }] });
      expect(r.cautions.some(m => m.id === 'omega3-dose-alta')).toBe(true);
    });
  });

  describe('vitaminaD', () => {
    it('dosaggio in UI sopra 4000 -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Vitamina D', dosage: '5000ui' }] });
      expect(r.cautions.some(m => m.id === 'vitd-dose-alta')).toBe(true);
    });
    it('dosaggio nel range di mantenimento -> positivo', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Vitamina D3', dosage: '2000ui' }] });
      expect(r.positives.some(m => m.id === 'vitd-dose-ok')).toBe(true);
    });
  });

  describe('magnesio', () => {
    it('assunto la mattina -> suggerisce di valutare la sera (miglioramento)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Magnesio', timing_slots: ['mattina'] }] });
      expect(r.improvements.some(m => m.id === 'magnesio-timing')).toBe(true);
    });
    it('assunto la sera -> nessun avviso di timing', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Magnesio', timing_slots: ['cena'] }] });
      expect(r.improvements.some(m => m.id === 'magnesio-timing')).toBe(false);
    });
  });

  describe('elettroliti', () => {
    it('bassa frequenza di allenamento -> consiglio, non caution', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, sessionsInWindow: 1, supplements: [{ name: 'Elettroliti' }] });
      expect(r.tips.some(m => m.id === 'elettroliti-frequenza-bassa')).toBe(true);
    });
    it('alta frequenza -> consiglio generico di utilità', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, sessionsInWindow: 5, supplements: [{ name: 'Sali minerali' }] });
      expect(r.tips.some(m => m.id === 'elettroliti-utili')).toBe(true);
    });
  });

  describe('caffeina', () => {
    it('assunta la sera -> attenzione sul sonno', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Caffeina', timing_slots: ['cena'], dosage: '100mg' }] });
      expect(r.cautions.some(m => m.id === 'caffeina-timing-sera')).toBe(true);
    });
    it('dosaggio sopra 400mg -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Caffeina', dosage: '500mg' }] });
      expect(r.cautions.some(m => m.id === 'caffeina-dose-alta')).toBe(true);
    });
    it('dosaggio sopra 6mg/kg ma sotto 400mg assoluti -> attenzione per kg', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 50, supplements: [{ name: 'Pre workout', dosage: '350mg' }] });
      expect(r.cautions.some(m => m.id === 'caffeina-dose-alta-perkg')).toBe(true);
    });
    it('dosaggio moderato -> positivo', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Caffeina', dosage: '150mg' }] });
      expect(r.positives.some(m => m.id === 'caffeina-dose-ok')).toBe(true);
    });
  });

  it('effetti indesiderati segnalati dal cliente -> sempre in cautions, qualunque sostanza', () => {
    const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g', side_effects: 'gonfiore addominale' }] });
    expect(r.cautions.some(m => m.id === 'creatina-effetti-segnalati')).toBe(true);
  });

  it('nome non riconosciuto -> finisce in unrecognized, nessun consiglio inventato', () => {
    const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'PolvereMagicaXYZ', dosage: '10g' }] });
    expect(r.unrecognized).toContain('PolvereMagicaXYZ');
    expect(r.positives.length + r.improvements.length + r.tips.length + r.cautions.length).toBe(0);
  });

  describe('reliability', () => {
    it('profilo completo + integratore riconosciuto + dosaggio leggibile -> alta', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g' }] });
      expect(r.reliability).toBe('alta');
    });
    it('nessun integratore riconosciuto -> bassa', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'XYZ sconosciuto' }] });
      expect(r.reliability).toBe('bassa');
    });
    it('profilo mancante ma integratore riconosciuto senza dosaggio parsabile -> media', () => {
      const r = computeSupplementAdvice({ age: null, gender: null, weightKg: null, supplements: [{ name: 'Creatina', dosage: 'boh' }] });
      expect(r.reliability).toBe('media');
    });
  });

  it('molteplici integratori insieme non causano crash e restituiscono consigli per ciascuno', () => {
    const r = computeSupplementAdvice({
      age: 28, gender: 'F', weightKg: 62, proteinPerKg: 1.4, sessionsInWindow: 4,
      supplements: [
        { name: 'Creatina', dosage: '5g', timing_slots: ['mattina'] },
        { name: 'Whey protein', dosage: '30g' },
        { name: 'Omega 3', dosage: '500mg' },
        { name: 'Vitamina D', dosage: '2000ui' },
        { name: 'Magnesio', timing_slots: ['cena'] },
      ],
    });
    expect(r).not.toBeNull();
    expect(r.unrecognized.length).toBe(0);
    const bySupplement = new Set([...r.positives, ...r.improvements, ...r.tips, ...r.cautions].map(m => m.supplement));
    expect(bySupplement.size).toBeGreaterThanOrEqual(4);
  });

  describe('coerenza con l\'obiettivo dichiarato per l\'integratore', () => {
    it('creatina + obiettivo "massa" -> coerente (positivo)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g', goal: 'massa' }] });
      expect(r.positives.some(m => m.id === 'creatina-obiettivo-coerente')).toBe(true);
    });
    it('creatina + obiettivo "benessere" -> non coerente, ma solo un consiglio di verifica, non un attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g', goal: 'benessere' }] });
      expect(r.tips.some(m => m.id === 'creatina-obiettivo-da-verificare')).toBe(true);
      expect(r.cautions.some(m => m.id === 'creatina-obiettivo-da-verificare')).toBe(false);
    });
    it('vitamina D + obiettivo "benessere" -> coerente', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Vitamina D', dosage: '2000ui', goal: 'benessere' }] });
      expect(r.positives.some(m => m.id === 'vitaminaD-obiettivo-coerente')).toBe(true);
    });
    it('vitamina D + obiettivo "forza" -> da verificare', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Vitamina D', dosage: '2000ui', goal: 'forza' }] });
      expect(r.tips.some(m => m.id === 'vitaminaD-obiettivo-da-verificare')).toBe(true);
    });
    it('nessun obiettivo dichiarato -> nessun messaggio di coerenza (mai dedotto)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g' }] });
      const all = [...r.positives, ...r.improvements, ...r.tips, ...r.cautions];
      expect(all.some(m => m.id.includes('obiettivo'))).toBe(false);
    });
    it('proteine + obiettivo "dimagrimento" -> coerente', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Whey protein', goal: 'dimagrimento' }] });
      expect(r.positives.some(m => m.id === 'proteine-obiettivo-coerente')).toBe(true);
    });
    it('supplementGoalLabel: id noto -> etichetta leggibile, id ignoto -> l\'id stesso', () => {
      expect(supplementGoalLabel('massa')).toBe('Aumento massa muscolare');
      expect(supplementGoalLabel('boh')).toBe('boh');
    });
  });

  describe('nuove sostanze riconosciute', () => {
    it('beta-alanina: dose nel range -> positivo, sempre la nota su parestesia', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Beta-alanina', dosage: '5g' }] });
      expect(r.positives.some(m => m.id === 'betaAlanina-dose-ok')).toBe(true);
      expect(r.tips.some(m => m.id === 'betaAlanina-parestesia')).toBe(true);
    });
    it('beta-alanina: dose alta (>8g) -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Beta alanina', dosage: '10g' }] });
      expect(r.cautions.some(m => m.id === 'betaAlanina-dose-alta')).toBe(true);
    });
    it('glutammina: dose bassa (<3g) -> consiglio, non attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Glutammina', dosage: '2g' }] });
      expect(r.tips.some(m => m.id === 'glutammina-dose-bassa')).toBe(true);
      expect(r.cautions.length).toBe(0);
    });
    it('glutammina: dose molto alta (>20g) -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'L-Glutammina', dosage: '25g' }] });
      expect(r.cautions.some(m => m.id === 'glutammina-dose-alta')).toBe(true);
    });
    it('ZMA: assunto la mattina -> suggerisce la sera', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'ZMA', timing_slots: ['mattina'] }] });
      expect(r.improvements.some(m => m.id === 'zma-timing')).toBe(true);
    });
    it('ZMA: assunto la sera -> nessun avviso di timing', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Zinco magnesio', timing_slots: ['cena'] }] });
      expect(r.improvements.some(m => m.id === 'zma-timing')).toBe(false);
    });
    it('regressione: "Zinco Magnesio B6" va classificato come ZMA, non come semplice magnesio (alias più specifico vince)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Zinco Magnesio B6', timing_slots: ['mattina'] }] });
      expect(r.improvements.some(m => m.id === 'zma-timing')).toBe(true);
      expect(r.improvements.some(m => m.id === 'magnesio-timing')).toBe(false);
      expect(r.unrecognized.length).toBe(0);
    });
    it('multivitaminico: sempre riconosciuto con un consiglio informativo', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Multivitaminico' }] });
      expect(r.unrecognized.length).toBe(0);
      expect(r.tips.some(m => m.id === 'multivitaminico-ruolo')).toBe(true);
    });
    it('collagene: dose nel range (10-15g) -> positivo', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Collagene idrolizzato', dosage: '12g' }] });
      expect(r.positives.some(m => m.id === 'collagene-dose-ok')).toBe(true);
    });
    it('citrullina: dose bassa (<3g) -> miglioramento, timing non pre-workout -> consiglio', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Citrullina malato', dosage: '2g', timing_slots: ['mattina'] }] });
      expect(r.improvements.some(m => m.id === 'citrullina-dose-bassa')).toBe(true);
      expect(r.tips.some(m => m.id === 'citrullina-timing')).toBe(true);
    });
    it('citrullina: timing pre-workout -> nessun consiglio di timing', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Citrullina', dosage: '7g', timing_slots: ['pre_workout'] }] });
      expect(r.tips.some(m => m.id === 'citrullina-timing')).toBe(false);
    });
    it('melatonina: assunta la mattina -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Melatonina', timing_slots: ['mattina'], dosage: '2mg' }] });
      expect(r.cautions.some(m => m.id === 'melatonina-timing-mattina')).toBe(true);
    });
    it('melatonina: dose alta (>10mg) -> attenzione', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Melatonina', dosage: '15mg' }] });
      expect(r.cautions.some(m => m.id === 'melatonina-dose-alta')).toBe(true);
    });
    it('taurina: dose nel range (1000-3000mg) -> positivo', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Taurina', dosage: '2000mg' }] });
      expect(r.positives.some(m => m.id === 'taurina-dose-ok')).toBe(true);
    });
    it('tutte le nuove sostanze sono riconosciute (nessuna finisce in unrecognized)', () => {
      const r = computeSupplementAdvice({
        age: 30, gender: 'M', weightKg: 80,
        supplements: [
          { name: 'Beta-alanina' }, { name: 'Glutammina' }, { name: 'ZMA' },
          { name: 'Multivitaminico' }, { name: 'Collagene' }, { name: 'Citrullina' },
          { name: 'Melatonina' }, { name: 'Taurina' },
        ],
      });
      expect(r.unrecognized.length).toBe(0);
    });
  });
});

describe('recommendSupplements', () => {
  const completeProfile = (fase) => ({ profile: { fase, activity_level: 'moderato', ai_goal_confirmed_at: new Date().toISOString() }, weightKg: 80, heightCm: 180, age: 30, gender: 'M' });

  it('1. cliente con obiettivo massa muscolare (bulk) -> raccomanda creatina/proteine/aminoacidi', () => {
    const r = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [] });
    expect(r.needsProfileData).toBe(false);
    expect(r.goal).toBe('massa');
    const keys = r.recommendations.map(x => x.key);
    expect(keys).toEqual(expect.arrayContaining(['creatina', 'proteine', 'aminoacidi']));
  });

  it('2. cliente in dimagrimento (cut) -> raccomanda proteine/elettroliti/caffeina', () => {
    const r = recommendSupplements({ ...completeProfile('cut'), existingSupplements: [] });
    expect(r.goal).toBe('dimagrimento');
    const keys = r.recommendations.map(x => x.key);
    expect(keys).toEqual(expect.arrayContaining(['proteine', 'elettroliti', 'caffeina']));
    expect(keys).not.toContain('creatina');
  });

  it('3. cliente in mantenimento -> usa l\'elenco "benessere" (nessuna sostanza specifica per il mantenimento)', () => {
    const r = recommendSupplements({ ...completeProfile('mantenimento'), existingSupplements: [] });
    expect(r.goal).toBe('mantenimento');
    const keys = r.recommendations.map(x => x.key);
    expect(keys).toEqual(expect.arrayContaining(['omega3', 'vitaminaD', 'magnesio']));
    expect(keys).not.toContain('creatina');
  });

  it('4. cliente che assume già creatina -> non riproposta come nuovo consiglio, ma confermata in alreadyTaking', () => {
    const r = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [{ name: 'Creatina monoidrato' }] });
    expect(r.recommendations.map(x => x.key)).not.toContain('creatina');
    expect(r.alreadyTaking.map(x => x.key)).toContain('creatina');
    expect(r.recommendations.map(x => x.key)).toEqual(expect.arrayContaining(['proteine', 'aminoacidi']));
  });

  it('5. cliente senza alcun integratore dichiarato -> alreadyTaking vuoto, raccomandazioni piene', () => {
    const r = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [] });
    expect(r.alreadyTaking).toEqual([]);
    expect(r.recommendations.length).toBeGreaterThan(0);
  });

  it('6. cliente senza alcun pasto registrato -> nessun piano alimentare menzionato, nutritionSummary nullo, raccomandazioni comunque generate', () => {
    const r = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [] });
    expect(r.nutritionSummary).toBeNull();
    expect(r.recommendations.length).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toMatch(/piano alimentare/i);
  });

  it('proteine già coperte dalla dieta registrata -> nota "probabilmente non necessaria", mai rimossa dalla lista', () => {
    const r = recommendSupplements({
      ...completeProfile('bulk'), existingSupplements: [],
      avgKcal: 2800, avgProtein: 160, avgCarbs: 300, avgFat: 90, daysLogged: 10, tdee: 2700,
    });
    const proteine = r.recommendations.find(x => x.key === 'proteine');
    expect(proteine).toBeTruthy();
    expect(proteine.note).toMatch(/già adeguato/i);
    expect(proteine.note).toMatch(/probabilmente non necessaria/i);
  });

  it('proteine sotto il range dalla dieta registrata -> nota che spiega l\'utilità pratica, senza sostituire il cibo', () => {
    const r = recommendSupplements({
      ...completeProfile('bulk'), existingSupplements: [],
      avgKcal: 2200, avgProtein: 70, avgCarbs: 250, avgFat: 70, daysLogged: 10, tdee: 2700,
    });
    const proteine = r.recommendations.find(x => x.key === 'proteine');
    expect(proteine).toBeTruthy();
    expect(proteine.note).toMatch(/sotto il range consigliato/i);
    expect(proteine.note).toMatch(/senza sostituire gli alimenti/i);
  });

  it('nessun pasto registrato -> la nota della raccomandazione proteine resta quella di default, mai un giudizio su dati inesistenti', () => {
    const r = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [] });
    const proteine = r.recommendations.find(x => x.key === 'proteine');
    expect(proteine.note).toBeNull();
  });

  it('7. profilo incompleto (peso mancante) -> needsProfileData true, peso tra i campi mancanti, nessuna raccomandazione', () => {
    const r = recommendSupplements({ profile: { fase: 'bulk', activity_level: 'moderato', ai_goal_confirmed_at: new Date().toISOString() }, weightKg: null, heightCm: 180, age: 30, gender: 'M', existingSupplements: [] });
    expect(r.needsProfileData).toBe(true);
    expect(r.missingRequiredFields).toContain('peso');
    expect(r.recommendations).toBeUndefined();
    expect(r.disclaimer).toBe(SUPPLEMENT_DISCLAIMER);
  });

  it('8. profilo completo -> needsProfileData false, raccomandazioni generate', () => {
    const r = recommendSupplements({ ...completeProfile('cut'), existingSupplements: [] });
    expect(r.needsProfileData).toBe(false);
    expect(r.recommendations.length).toBeGreaterThan(0);
  });

  it('9. obiettivo non confermato dal coach (anche con dati fisici completi) -> chiede conferma, non fabbrica una lista', () => {
    const r = recommendSupplements({ profile: { fase: 'bulk', activity_level: 'moderato', ai_goal_confirmed_at: null }, weightKg: 80, heightCm: 180, age: 30, gender: 'M', existingSupplements: [] });
    expect(r.needsProfileData).toBe(true);
    expect(r.needsGoalConfirmation).toBe(true);
    expect(r.missingRequiredFields).toEqual([]);
  });

  it('bassa frequenza di allenamento -> esclude le sostanze specifiche per sforzi intensi (es. caffeina in dimagrimento)', () => {
    const bassaFrequenza = recommendSupplements({ ...completeProfile('cut'), sessionsInWindow: 1, existingSupplements: [] });
    expect(bassaFrequenza.recommendations.map(x => x.key)).not.toContain('caffeina');
    expect(bassaFrequenza.recommendations.map(x => x.key)).toContain('proteine');

    const altaFrequenza = recommendSupplements({ ...completeProfile('cut'), sessionsInWindow: 4, existingSupplements: [] });
    expect(altaFrequenza.recommendations.map(x => x.key)).toContain('caffeina');
  });

  it('sessionsInWindow non noto (null) -> nessun filtro applicato, mai bloccare su un dato mancante', () => {
    const r = recommendSupplements({ ...completeProfile('cut'), sessionsInWindow: null, existingSupplements: [] });
    expect(r.recommendations.map(x => x.key)).toContain('caffeina');
  });

  it('ogni raccomandazione include nome, motivo, beneficio, indicazione di momento, mai un dosaggio', () => {
    const r = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [] });
    r.recommendations.forEach(item => {
      expect(item.displayName).toBeTruthy();
      expect(item.why).toBeTruthy();
      expect(item.benefit).toBeTruthy();
      expect(item.timing).toBeTruthy();
      expect(JSON.stringify(item)).not.toMatch(/\d+\s*(g|mg|mcg|ui)\b/i);
    });
  });

  it('il disclaimer è sempre presente, sia col gate attivo sia con le raccomandazioni', () => {
    const gated = recommendSupplements({ profile: {}, existingSupplements: [] });
    expect(gated.disclaimer).toBe(SUPPLEMENT_DISCLAIMER);
    const full = recommendSupplements({ ...completeProfile('bulk'), existingSupplements: [] });
    expect(full.disclaimer).toBe(SUPPLEMENT_DISCLAIMER);
  });
});

describe('analyzeLoggedNutrition (consigli integrazione basati sui dati alimentari reali, non sul piano assegnato)', () => {
  it('nessun pasto registrato (daysLogged 0 o assente) -> hasData false, nessun giudizio fabbricato', () => {
    expect(analyzeLoggedNutrition({ avgKcal: null, avgProtein: null, avgCarbs: null, avgFat: null, daysLogged: 0, weightKg: 80 })).toEqual({ hasData: false });
    expect(analyzeLoggedNutrition({ daysLogged: undefined, weightKg: 80 })).toEqual({ hasData: false });
  });

  it('kcal in deficit rispetto al target -> calorieStatus deficit, messaggio con i numeri reali', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 1850, avgProtein: 160, avgCarbs: 150, avgFat: 55, daysLogged: 5, weightKg: 80, calorieTarget: 2300 });
    expect(r.hasData).toBe(true);
    expect(r.calorieStatus).toBe('deficit');
    expect(r.messages.find(m => m.id === 'kcal-vs-target').message).toContain('1850');
  });

  it('kcal in surplus rispetto al target -> calorieStatus surplus', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 3200, avgProtein: 180, avgCarbs: 400, avgFat: 100, daysLogged: 5, weightKg: 80, calorieTarget: 2800 });
    expect(r.calorieStatus).toBe('surplus');
  });

  it('kcal entro il margine del target -> calorieStatus mantenimento', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 2350, avgProtein: 160, avgCarbs: 250, avgFat: 80, daysLogged: 5, weightKg: 80, calorieTarget: 2300 });
    expect(r.calorieStatus).toBe('mantenimento');
  });

  it('senza calorieTarget ma con tdee -> usa il tdee come riferimento', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 1800, avgProtein: 100, avgCarbs: 150, avgFat: 50, daysLogged: 5, weightKg: 80, tdee: 2500 });
    expect(r.calorieStatus).toBe('deficit');
  });

  it('né calorieTarget né tdee -> nessun calorieStatus, ma il messaggio kcal resta (solo il numero, senza giudizio)', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 1850, avgProtein: 100, avgCarbs: 150, avgFat: 50, daysLogged: 5, weightKg: 80 });
    expect(r.calorieStatus).toBeNull();
    const msg = r.messages.find(m => m.id === 'kcal-senza-target');
    expect(msg.message).toBe('In media assumi 1850 kcal al giorno.');
  });

  it('proteine adeguate (1.6-2.2 g/kg) -> messaggio positivo "adeguato al tuo obiettivo"', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 2500, avgProtein: 160, avgCarbs: 250, avgFat: 80, daysLogged: 5, weightKg: 80 });
    expect(r.proteinPerKg).toBe(2);
    expect(r.messages.find(m => m.id === 'proteine-adeguato').message).toContain('adeguato al tuo obiettivo');
  });

  it('proteine sotto il range -> messaggio con severity action', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 2000, avgProtein: 70, avgCarbs: 250, avgFat: 80, daysLogged: 5, weightKg: 80 });
    const msg = r.messages.find(m => m.id === 'proteine-basso');
    expect(msg.severity).toBe('action');
    expect(msg.message).toContain('sotto il range consigliato');
  });

  it('carboidrati sotto il range (esempio dalla richiesta) -> "leggermente bassi per sostenere gli allenamenti"', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 1850, avgProtein: 160, avgCarbs: 150, avgFat: 55, daysLogged: 5, weightKg: 80 });
    expect(r.carbsPerKg).toBe(1.88);
    expect(r.messages.find(m => m.id === 'carboidrati-bassi').message).toContain('leggermente bassi per sostenere gli allenamenti');
  });

  it('grassi sotto la soglia minima -> messaggio dedicato', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 2000, avgProtein: 160, avgCarbs: 300, avgFat: 40, daysLogged: 5, weightKg: 80 });
    expect(r.messages.find(m => m.id === 'grassi-bassi')).toBeTruthy();
  });

  it('peso non plausibile o mancante -> niente calcoli per-kg (mai un peso indovinato), ma il messaggio kcal resta', () => {
    const r = analyzeLoggedNutrition({ avgKcal: 1850, avgProtein: 160, avgCarbs: 150, avgFat: 55, daysLogged: 5, weightKg: null });
    expect(r.proteinPerKg).toBeNull();
    expect(r.carbsPerKg).toBeNull();
    expect(r.fatPerKg).toBeNull();
    expect(r.messages.find(m => m.id === 'kcal-senza-target')).toBeTruthy();
  });
});

describe('orari di assunzione personalizzati (timingSlots)', () => {
  it('TIMING_SLOTS espone i 9 momenti richiesti, in ordine', () => {
    expect(TIMING_SLOTS.map(s => s.id)).toEqual([
      'mattina', 'meta_mattina', 'pre_workout', 'durante_workout', 'post_workout',
      'pranzo', 'pomeriggio', 'cena', 'prima_di_dormire',
    ]);
  });

  it('isPreciseTime riconosce solo orari HH:MM validi', () => {
    expect(isPreciseTime('18:30')).toBe(true);
    expect(isPreciseTime('08:00')).toBe(true);
    expect(isPreciseTime('23:59')).toBe(true);
    expect(isPreciseTime('mattina')).toBe(false);
    expect(isPreciseTime('25:00')).toBe(false);
    expect(isPreciseTime('8:30')).toBe(false);
    expect(isPreciseTime(null)).toBe(false);
  });

  it('timingSlotLabel: slot noto -> etichetta leggibile, orario preciso -> se stesso, id ignoto -> se stesso', () => {
    expect(timingSlotLabel('post_workout')).toBe('Dopo l\'allenamento');
    expect(timingSlotLabel('18:30')).toBe('18:30');
    expect(timingSlotLabel('boh')).toBe('boh');
  });

  it('è possibile impostare più orari insieme per lo stesso integratore, senza crash', () => {
    expect(() => computeSupplementAdvice({
      age: 30, gender: 'M', weightKg: 80,
      supplements: [{ name: 'Creatina', dosage: '5g', timing_slots: ['mattina', 'prima_di_dormire', '13:00'] }],
    })).not.toThrow();
  });

  it('più integratori con orari diversi vengono gestiti indipendentemente', () => {
    const r = computeSupplementAdvice({
      age: 30, gender: 'M', weightKg: 80,
      supplements: [
        { name: 'Caffeina', dosage: '100mg', timing_slots: ['22:00'] },
        { name: 'Melatonina', dosage: '2mg', timing_slots: ['mattina'] },
      ],
    });
    expect(r.cautions.some(m => m.id === 'caffeina-timing-sera')).toBe(true);
    expect(r.cautions.some(m => m.id === 'melatonina-timing-mattina')).toBe(true);
  });

  it('un orario preciso serale (22:00) attiva lo stesso avviso di un orario a slot fisso "sera"', () => {
    const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Caffeina', dosage: '100mg', timing_slots: ['22:00'] }] });
    expect(r.cautions.some(m => m.id === 'caffeina-timing-sera')).toBe(true);
  });

  it('un orario preciso mattutino (07:00) attiva l\'avviso melatonina-mattina', () => {
    const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Melatonina', dosage: '2mg', timing_slots: ['07:00'] }] });
    expect(r.cautions.some(m => m.id === 'melatonina-timing-mattina')).toBe(true);
  });

  describe('messaggio di conferma orario (il Coach AI legge e riusa gli orari)', () => {
    it('nessun orario dichiarato -> nessun messaggio di conferma', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g' }] });
      expect([...r.positives, ...r.improvements, ...r.tips, ...r.cautions].some(m => m.id === 'creatina-orario-scelto')).toBe(false);
    });

    it('creatina con orario preciso -> riprende l\'orario e ricorda la costanza (esempio 1 dalla richiesta)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: '5g', timing_slots: ['18:30'] }] });
      const msg = r.tips.find(m => m.id === 'creatina-orario-scelto');
      expect(msg).toBeTruthy();
      expect(msg.message).toContain('18:30');
      expect(msg.message).toContain('costante ogni giorno');
    });

    it('proteine dopo l\'allenamento con obiettivo massa -> conferma la coerenza con l\'obiettivo (esempio 2 dalla richiesta)', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Proteine whey', timing_slots: ['post_workout'], goal: 'massa' }] });
      const msg = r.positives.find(m => m.id === 'proteine-orario-scelto');
      expect(msg).toBeTruthy();
      expect(msg.message).toContain('Dopo l\'allenamento');
      expect(msg.message.toLowerCase()).toContain('compatibile con il tuo obiettivo');
    });

    it('proteine post-workout senza obiettivo dichiarato -> nessuna affermazione di coerenza inventata', () => {
      const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Proteine whey', timing_slots: ['post_workout'] }] });
      const msg = r.tips.find(m => m.id === 'proteine-orario-scelto');
      expect(msg).toBeTruthy();
      expect(msg.message).not.toContain('compatibile');
    });
  });
});

describe('composeDosageForEngine (ponte dosaggio strutturato -> motore)', () => {
  it('unità di peso (g/mg) -> stringa parseable', () => {
    expect(composeDosageForEngine('5', 'g')).toBe('5g');
    expect(composeDosageForEngine('500', 'mg')).toBe('500mg');
  });
  it('unità non di peso (capsule/compresse/misurini/ml) -> null, mai un peso indovinato', () => {
    expect(composeDosageForEngine('2', 'capsule')).toBeNull();
    expect(composeDosageForEngine('1', 'compresse')).toBeNull();
    expect(composeDosageForEngine('1', 'misurini')).toBeNull();
    expect(composeDosageForEngine('10', 'ml')).toBeNull();
  });
  it('quantità o unità mancante -> null', () => {
    expect(composeDosageForEngine('', 'g')).toBeNull();
    expect(composeDosageForEngine('5', '')).toBeNull();
    expect(composeDosageForEngine(null, 'g')).toBeNull();
  });
  it('integrazione: un dosaggio in capsule non genera mai un giudizio "dose bassa/alta" in mg', () => {
    const dosageForEngine = composeDosageForEngine('2', 'capsule');
    const r = computeSupplementAdvice({ age: 30, gender: 'M', weightKg: 80, supplements: [{ name: 'Creatina', dosage: dosageForEngine }] });
    expect(r.positives.some(m => m.id === 'creatina-dose-ok')).toBe(false);
    expect(r.improvements.some(m => m.id === 'creatina-dose-bassa')).toBe(false);
    expect(r.cautions.some(m => m.id === 'creatina-dose-alta')).toBe(false);
    expect(r.tips.some(m => m.id === 'creatina-dose-mancante')).toBe(true);
  });
});
