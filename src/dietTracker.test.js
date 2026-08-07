// Test del motore di risoluzione "pezzo singolo / porzione" per lo scanner barcode: senza questi
// parser, l'app assumeva sempre 100g come quantità scansionata, indipendentemente dal fatto che il
// prodotto fosse un multipack (es. una confezione da 6 barrette da 25g) o avesse una porzione
// singola diversa dichiarata in etichetta — il bug segnalato dal cliente.
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  parseMultipackPieceGrams, parseServingGrams, resolvePieceInfo, confirmImplausibleGrams, IMPLAUSIBLE_GRAMS_THRESHOLD,
  IMPLAUSIBLE_MIN_GRAMS_THRESHOLD, confirmImplausibleUnitQty, IMPLAUSIBLE_UNIT_QTY_THRESHOLD, pluralizeUnit, FOODS,
} from './DietTracker.jsx';

describe('parseMultipackPieceGrams', () => {
  it('multipack nel formato "NxYg" -> peso del singolo pezzo', () => {
    expect(parseMultipackPieceGrams('6x25g')).toBe(25);
    expect(parseMultipackPieceGrams('6 x 25 g')).toBe(25);
    expect(parseMultipackPieceGrams('10x30 g')).toBe(30);
    expect(parseMultipackPieceGrams('4 X 125g')).toBe(125);
  });

  it('accetta il simbolo "×" e la virgola decimale italiana', () => {
    expect(parseMultipackPieceGrams('3 × 12,5 g')).toBe(12.5);
  });

  it('funziona anche con "ml" per i liquidi', () => {
    expect(parseMultipackPieceGrams('6x200ml')).toBe(200);
  });

  it('formato ambiguo o assente -> null, mai una stima inventata', () => {
    expect(parseMultipackPieceGrams('250 g')).toBeNull();
    expect(parseMultipackPieceGrams('circa 6 pezzi')).toBeNull();
    expect(parseMultipackPieceGrams('1 kg')).toBeNull();
    expect(parseMultipackPieceGrams('')).toBeNull();
    expect(parseMultipackPieceGrams(null)).toBeNull();
    expect(parseMultipackPieceGrams(undefined)).toBeNull();
  });
});

describe('parseServingGrams', () => {
  it('porzione dichiarata da Open Food Facts in un formato chiaro', () => {
    expect(parseServingGrams('25 g')).toBe(25);
    expect(parseServingGrams('25g')).toBe(25);
    expect(parseServingGrams('25 g (1 biscotto)')).toBe(25);
    expect(parseServingGrams('30 ml')).toBe(30);
  });

  it('accetta la virgola decimale italiana', () => {
    expect(parseServingGrams('12,5 g')).toBe(12.5);
  });

  it('formato ambiguo o assente -> null, mai una stima inventata', () => {
    expect(parseServingGrams('una porzione')).toBeNull();
    expect(parseServingGrams('')).toBeNull();
    expect(parseServingGrams(null)).toBeNull();
    expect(parseServingGrams(undefined)).toBeNull();
  });
});

describe('resolvePieceInfo (motore di decisione usato sia per i risultati OFF freschi sia per la cache)', () => {
  it('1. prodotto singolo con porzione dichiarata (es. snack da 30g) -> usa la porzione', () => {
    const r = resolvePieceInfo('30 g', '30 g');
    expect(r.unit).toBe('porzione');
    expect(r.unitGrams).toBe(30);
  });

  it('2. multipack (es. confezione da 6 barrette da 25g) -> usa il peso del singolo pezzo', () => {
    const r = resolvePieceInfo('6x25g', null);
    expect(r.unit).toBe('pezzo');
    expect(r.unitGrams).toBe(25);
  });

  it('3. multipack con anche una porzione dichiarata -> il multipack ha priorità (dato più oggettivo)', () => {
    const r = resolvePieceInfo('10 x 30 g', '35 g');
    expect(r.unit).toBe('pezzo');
    expect(r.unitGrams).toBe(30);
  });

  it('4. confezione famiglia senza alcuna informazione di porzione -> nessun valore inventato', () => {
    const r = resolvePieceInfo('1 kg', null);
    expect(r.unit).toBeUndefined();
    expect(r.unitGrams).toBeUndefined();
  });

  it('5. prodotto di supermercato generico senza quantity né serving_size -> nessun valore inventato', () => {
    const r = resolvePieceInfo(undefined, undefined);
    expect(r.unit).toBeUndefined();
    expect(r.unitGrams).toBeUndefined();
  });

  it('6. quantity ambigua ma serving_size chiara -> usa comunque la porzione', () => {
    const r = resolvePieceInfo('confezione da 250g', '25 g');
    expect(r.unit).toBe('porzione');
    expect(r.unitGrams).toBe(25);
  });
});

// Nato da un caso reale segnalato dal coach: un cliente ha digitato "31250" invece di una quantità
// plausibile, e l'app ha salvato in silenzio 45938 kcal per una sola voce del diario (totale
// giornaliero assurdo). confirmImplausibleGrams non inventa mai un valore diverso da quello
// digitato: chiede solo conferma esplicita sopra la soglia, senza bloccare un caso limite reale.
describe('confirmImplausibleGrams', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sotto la soglia -> nessuna conferma richiesta, sempre true', () => {
    const confirmSpy = vi.fn();
    vi.stubGlobal('confirm', confirmSpy);
    expect(confirmImplausibleGrams(300, 'Pollo')).toBe(true);
    expect(confirmImplausibleGrams(IMPLAUSIBLE_GRAMS_THRESHOLD, 'Pollo')).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('sopra la soglia -> chiede conferma, il risultato riflette la scelta dell\'utente', () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    expect(confirmImplausibleGrams(31250, 'Bulgur e quinoa')).toBe(true);

    vi.stubGlobal('confirm', vi.fn(() => false));
    expect(confirmImplausibleGrams(31250, 'Bulgur e quinoa')).toBe(false);
  });

  it('il messaggio di conferma riporta il valore esatto digitato, mai un numero diverso', () => {
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    confirmImplausibleGrams(31250, 'Bulgur e quinoa');
    const message = confirmSpy.mock.calls[0][0];
    expect(message).toContain('31250g');
    expect(message).toContain('31.3kg');
    expect(message).toContain('Bulgur e quinoa');
  });

  // Nato da un caso reale opposto al precedente: un cliente ha digitato "0.186" invece di "186",
  // e l'app ha salvato in silenzio 0 kcal / 0 proteine per un intero secondo piatto (nessuna delle
  // due soglie preesistenti lo intercetta: 0.186g è ben sotto anche la soglia massima). Il totale
  // giornaliero risultava così artificiosamente basso in proteine nonostante il pasto fosse reale.
  it('valore diverso da zero ma quasi nullo -> chiede conferma', () => {
    const confirmSpy = vi.fn();
    vi.stubGlobal('confirm', confirmSpy);
    expect(confirmImplausibleGrams(0, 'Cotoletta alla milanese')).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();

    vi.stubGlobal('confirm', vi.fn(() => true));
    expect(confirmImplausibleGrams(0.186, 'Cotoletta alla milanese')).toBe(true);

    vi.stubGlobal('confirm', vi.fn(() => false));
    expect(confirmImplausibleGrams(0.186, 'Cotoletta alla milanese')).toBe(false);
  });

  it('esattamente alla soglia minima (1g) -> nessuna conferma richiesta', () => {
    const confirmSpy = vi.fn();
    vi.stubGlobal('confirm', confirmSpy);
    expect(confirmImplausibleGrams(IMPLAUSIBLE_MIN_GRAMS_THRESHOLD, 'Caffè (senza zucchero)')).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});

// Nato dallo stesso caso reale: la causa vera non era un errore di battitura ma un'ambiguità del
// campo "quantità" per alimenti con una porzione dichiarata (es. 125g a porzione) — digitare "250"
// pensando ai grammi viene invece letto come 250 porzioni. confirmImplausibleGrams da solo non
// basta: un pezzo/porzione piccolo (es. 2g) può nascondere un conteggio assurdo dietro un totale in
// grammi ancora plausibile (25 pezzi da 2g = 50g).
describe('confirmImplausibleUnitQty', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sotto la soglia -> nessuna conferma richiesta, sempre true', () => {
    const confirmSpy = vi.fn();
    vi.stubGlobal('confirm', confirmSpy);
    expect(confirmImplausibleUnitQty(2, 'porzioni', 'Bulgur e quinoa')).toBe(true);
    expect(confirmImplausibleUnitQty(IMPLAUSIBLE_UNIT_QTY_THRESHOLD, 'porzioni', 'Bulgur e quinoa')).toBe(true);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('sopra la soglia -> chiede conferma, il risultato riflette la scelta dell\'utente', () => {
    vi.stubGlobal('confirm', vi.fn(() => true));
    expect(confirmImplausibleUnitQty(250, 'porzioni', 'Bulgur e quinoa')).toBe(true);

    vi.stubGlobal('confirm', vi.fn(() => false));
    expect(confirmImplausibleUnitQty(250, 'porzioni', 'Bulgur e quinoa')).toBe(false);
  });

  it('il messaggio riporta il conteggio esatto e il nome dell\'alimento', () => {
    const confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    confirmImplausibleUnitQty(250, 'porzioni', 'Bulgur e quinoa');
    const message = confirmSpy.mock.calls[0][0];
    expect(message).toContain('250 porzioni');
    expect(message).toContain('Bulgur e quinoa');
  });
});

// Nato da una richiesta del coach: quando un cliente registra "uova", vuole poter scegliere la
// taglia (piccolo/medio/grande/extra grande) invece di dover indovinare i grammi a occhio.
// I grammi per taglia devono restare coerenti con kcal/p/c/f per 100g già presenti sulla stessa
// voce, che sono valori della sola parte edibile (guscio escluso): usare le fasce di peso
// normative UE (che includono il guscio) sovrastimerebbe le calorie.
describe('FOODS: "Uovo intero" ha le taglie per la selezione rapida', () => {
  it('espone 4 taglie con pesi in grammi crescenti', () => {
    const uovo = FOODS.find(f => f.n === 'Uovo intero');
    expect(uovo.sizes).toBeDefined();
    expect(uovo.sizes.map(s => s.label)).toEqual(['Piccolo', 'Medio', 'Grande', 'Extra grande']);
    const grams = uovo.sizes.map(s => s.grams);
    expect(grams).toEqual([...grams].sort((a, b) => a - b));
    grams.forEach(g => expect(g).toBeGreaterThan(0));
  });

  it('non introduce le taglie su Albume o Uova di quaglia, non richieste', () => {
    expect(FOODS.find(f => f.n === 'Albume').sizes).toBeUndefined();
    expect(FOODS.find(f => f.n === 'Uova di quaglia').sizes).toBeUndefined();
  });
});

describe('pluralizeUnit', () => {
  it('pluralizza correttamente i 3 unici valori possibili in tutta l\'app', () => {
    expect(pluralizeUnit('porzione')).toBe('porzioni');
    expect(pluralizeUnit('pezzo')).toBe('pezzi');
    expect(pluralizeUnit('tazzina da caffè')).toBe('tazzine da caffè');
  });

  it('valore sconosciuto -> restituito invariato, mai un plurale indovinato', () => {
    expect(pluralizeUnit('scatola')).toBe('scatola');
    expect(pluralizeUnit(undefined)).toBeUndefined();
  });
});
