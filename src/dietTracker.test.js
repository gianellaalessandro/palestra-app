// Test del motore di risoluzione "pezzo singolo / porzione" per lo scanner barcode: senza questi
// parser, l'app assumeva sempre 100g come quantità scansionata, indipendentemente dal fatto che il
// prodotto fosse un multipack (es. una confezione da 6 barrette da 25g) o avesse una porzione
// singola diversa dichiarata in etichetta — il bug segnalato dal cliente.
import { describe, it, expect } from 'vitest';
import { parseMultipackPieceGrams, parseServingGrams, resolvePieceInfo } from './DietTracker.jsx';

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
