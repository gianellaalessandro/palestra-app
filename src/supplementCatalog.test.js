// Il catalogo è puro dato consumato dalla UI: questi test verificano solo le invarianti
// strutturali (nessun id duplicato, nessuna categoria orfana) e le funzioni di ricerca/
// ordinamento, non i singoli contenuti testuali.
import { describe, it, expect } from 'vitest';
import {
  SUPPLEMENT_CATEGORIES, SUPPLEMENT_CATALOG, DOSAGE_UNITS, WEEKDAYS, ALL_WEEKDAY_IDS,
  categoryLabel, categoryIcon, findCatalogItem, itemsByCategory, searchCatalog, sortCatalog,
  groupByCategory,
} from './supplementCatalog.js';

describe('SUPPLEMENT_CATALOG: invarianti strutturali', () => {
  it('nessun id duplicato', () => {
    const ids = SUPPLEMENT_CATALOG.map(i => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('ogni voce ha nome, categoria valida e descrizione non vuota', () => {
    const validCategories = new Set(SUPPLEMENT_CATEGORIES.map(c => c.id));
    SUPPLEMENT_CATALOG.forEach(item => {
      expect(item.name).toBeTruthy();
      expect(validCategories.has(item.category)).toBe(true);
      expect(item.description && item.description.length).toBeGreaterThan(0);
    });
  });
  it('il catalogo è ampio (almeno 60 voci, come richiesto)', () => {
    expect(SUPPLEMENT_CATALOG.length).toBeGreaterThanOrEqual(60);
  });
  it('copre tutte le 15 categorie richieste, tranne "altri_integratori" riservata alle voci manuali', () => {
    expect(SUPPLEMENT_CATEGORIES.length).toBe(15);
    const used = new Set(SUPPLEMENT_CATALOG.map(i => i.category));
    SUPPLEMENT_CATEGORIES.forEach(c => {
      if (c.id === 'altri_integratori') return;
      expect(used.has(c.id)).toBe(true);
    });
  });
});

describe('categoryLabel / categoryIcon', () => {
  it('id noto -> etichetta/icona reali, id ignoto -> fallback', () => {
    expect(categoryLabel('creatina')).toBe('Creatina');
    expect(categoryIcon('creatina')).toBe('💪');
    expect(categoryLabel('boh')).toBe('boh');
    expect(categoryIcon('boh')).toBe('📦');
  });
});

describe('findCatalogItem / itemsByCategory', () => {
  it('trova una voce nota per id, null per id ignoto', () => {
    expect(findCatalogItem('creatina-monoidrato')?.name).toBe('Creatina Monoidrato');
    expect(findCatalogItem('non-esiste')).toBeNull();
  });
  it('itemsByCategory restituisce solo voci di quella categoria', () => {
    const items = itemsByCategory('creatina');
    expect(items.length).toBeGreaterThan(0);
    items.forEach(i => expect(i.category).toBe('creatina'));
  });
});

describe('searchCatalog', () => {
  it('query vuota -> intero catalogo', () => {
    expect(searchCatalog('').length).toBe(SUPPLEMENT_CATALOG.length);
    expect(searchCatalog(undefined).length).toBe(SUPPLEMENT_CATALOG.length);
  });
  it('cerca per nome, case-insensitive', () => {
    const r = searchCatalog('creatina');
    expect(r.length).toBeGreaterThanOrEqual(3);
    expect(r.every(i => i.name.toLowerCase().includes('creatina'))).toBe(true);
  });
  it('cerca anche per nome della categoria', () => {
    const r = searchCatalog('vitamine');
    expect(r.some(i => i.category === 'vitamine')).toBe(true);
  });
  it('nessun risultato per una query senza corrispondenze', () => {
    expect(searchCatalog('xyznonesiste')).toEqual([]);
  });
});

describe('sortCatalog', () => {
  it('alfabetico: ordina per nome (collazione italiana)', () => {
    const sorted = sortCatalog(SUPPLEMENT_CATALOG, 'alfabetico');
    const names = sorted.map(i => i.name);
    const expected = [...names].sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
    expect(names).toEqual(expected);
  });
  it('popolari: le voci con popular:true vengono prima', () => {
    const sorted = sortCatalog(SUPPLEMENT_CATALOG, 'popolari');
    const firstNonPopularIdx = sorted.findIndex(i => !i.popular);
    const lastPopularIdx = sorted.map(i => !!i.popular).lastIndexOf(true);
    expect(firstNonPopularIdx === -1 || lastPopularIdx < firstNonPopularIdx).toBe(true);
  });
  it('preferiti: le voci con id in favoriteIds vengono prima', () => {
    const favIds = ['whey-hydro', 'ferro'];
    const sorted = sortCatalog(SUPPLEMENT_CATALOG, 'preferiti', favIds);
    expect(sorted.slice(0, 2).map(i => i.id).sort()).toEqual([...favIds].sort());
  });
  it('categoria (default): raggruppato secondo l\'ordine di SUPPLEMENT_CATEGORIES', () => {
    const sorted = sortCatalog(SUPPLEMENT_CATALOG, 'categoria');
    const order = SUPPLEMENT_CATEGORIES.map(c => c.id);
    let lastIdx = -1;
    sorted.forEach(item => {
      const idx = order.indexOf(item.category);
      expect(idx).toBeGreaterThanOrEqual(lastIdx);
      lastIdx = idx;
    });
  });
  it('non muta l\'array originale', () => {
    const before = [...SUPPLEMENT_CATALOG];
    sortCatalog(SUPPLEMENT_CATALOG, 'alfabetico');
    expect(SUPPLEMENT_CATALOG).toEqual(before);
  });
});

describe('groupByCategory', () => {
  it('raggruppa nell\'ordine di SUPPLEMENT_CATEGORIES, senza perdere elementi', () => {
    const groups = groupByCategory(SUPPLEMENT_CATALOG);
    const order = SUPPLEMENT_CATEGORIES.map(c => c.id);
    let lastIdx = -1;
    groups.forEach(([catId]) => {
      const idx = order.indexOf(catId);
      expect(idx).toBeGreaterThan(lastIdx);
      lastIdx = idx;
    });
    const total = groups.reduce((n, [, items]) => n + items.length, 0);
    expect(total).toBe(SUPPLEMENT_CATALOG.length);
  });
});

describe('DOSAGE_UNITS / WEEKDAYS', () => {
  it('DOSAGE_UNITS copre le unità richieste', () => {
    expect(DOSAGE_UNITS.map(u => u.id)).toEqual(['g', 'mg', 'capsule', 'compresse', 'misurini', 'ml']);
  });
  it('WEEKDAYS copre i 7 giorni, ALL_WEEKDAY_IDS è coerente', () => {
    expect(WEEKDAYS.length).toBe(7);
    expect(ALL_WEEKDAY_IDS).toEqual(WEEKDAYS.map(d => d.id));
  });
});
