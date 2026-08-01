// Catalogo consultabile degli integratori più comuni in ambito fitness/bodybuilding/sport.
// Solo dati puri, nessuna logica di calcolo (quella resta in coachAdvisor.js): pensato per essere
// esteso aggiungendo voci a SUPPLEMENT_CATALOG, senza dover toccare i componenti UI che lo
// consumano. Contiene esclusivamente integratori alimentari da banco, comunemente in vendita nei
// negozi di settore — nessuna sostanza dopante, nessun farmaco o prodotto soggetto a prescrizione.

export const SUPPLEMENT_CATEGORIES = [
  { id: 'proteine', label: 'Proteine', icon: '🥛' },
  { id: 'creatina', label: 'Creatina', icon: '💪' },
  { id: 'aminoacidi', label: 'Aminoacidi', icon: '🧬' },
  { id: 'performance', label: 'Performance', icon: '⚡' },
  { id: 'pre_workout', label: 'Pre Workout', icon: '🔥' },
  { id: 'recupero', label: 'Recupero', icon: '🔄' },
  { id: 'carboidrati', label: 'Carboidrati', icon: '🍚' },
  { id: 'vitamine', label: 'Vitamine', icon: '🍊' },
  { id: 'minerali', label: 'Minerali', icon: '🧂' },
  { id: 'salute_articolare', label: 'Salute articolare', icon: '🦴' },
  { id: 'digestione', label: 'Digestione', icon: '🌿' },
  { id: 'sonno_recupero', label: 'Sonno e recupero', icon: '🌙' },
  { id: 'benessere_generale', label: 'Benessere generale', icon: '🌱' },
  { id: 'adattogeni', label: 'Adattogeni', icon: '🍵' },
  { id: 'altri_integratori', label: 'Altri integratori', icon: '📦' },
];
export function categoryLabel(id) {
  return SUPPLEMENT_CATEGORIES.find(c => c.id === id)?.label || id;
}
export function categoryIcon(id) {
  return SUPPLEMENT_CATEGORIES.find(c => c.id === id)?.icon || '📦';
}

export const DOSAGE_UNITS = [
  { id: 'g', label: 'g' },
  { id: 'mg', label: 'mg' },
  { id: 'capsule', label: 'capsule' },
  { id: 'compresse', label: 'compresse' },
  { id: 'misurini', label: 'misurini' },
  { id: 'ml', label: 'ml' },
];

export const WEEKDAYS = [
  { id: 'lun', label: 'Lun' },
  { id: 'mar', label: 'Mar' },
  { id: 'mer', label: 'Mer' },
  { id: 'gio', label: 'Gio' },
  { id: 'ven', label: 'Ven' },
  { id: 'sab', label: 'Sab' },
  { id: 'dom', label: 'Dom' },
];
export const ALL_WEEKDAY_IDS = WEEKDAYS.map(d => d.id);

// Array vuoto o con tutti e 7 i giorni sono equivalenti per convenzione ("tutti i giorni"): il
// form di raccolta dati salva [] in quel caso invece di ripetere i 7 id, ma entrambe le forme
// devono restituire lo stesso riepilogo leggibile qui e in qualunque vista di sola lettura.
export function daysOfWeekSummary(days) {
  if (!days || days.length === 0 || days.length === 7) return 'Tutti i giorni';
  return days.map(d => WEEKDAYS.find(w => w.id === d)?.label || d).join(', ');
}

// `aliasKey`, quando presente, collega la voce alla sostanza già riconosciuta dal motore Coach AI
// in coachAdvisor.js (SUPPLEMENT_ALIASES): permette a computeSupplementAdvice/recommendSupplements
// di dare consigli specifici anche quando il nome arriva dal catalogo. Le voci senza aliasKey
// restano comunque selezionabili — il Coach AI semplicemente non ha ancora una regola dedicata per
// loro (finiscono in "unrecognized", mai un consiglio inventato). `popular`, quando vero, riflette
// solo quanto quella sostanza è comunemente usata nello sport in generale — non un dato calcolato
// dagli utenti reali dell'app — usato esclusivamente come criterio di ordinamento "più utilizzati"
// nel catalogo, mai mostrato come statistica.
export const SUPPLEMENT_CATALOG = [
  { id: 'creatina-monoidrato', name: 'Creatina Monoidrato', category: 'creatina', description: 'La forma di creatina più studiata: supporta forza e prestazioni negli sport di potenza.', aliasKey: 'creatina', popular: true },
  { id: 'creatina-hcl', name: 'Creatina HCl', category: 'creatina', description: 'Creatina cloridrato, più solubile in acqua: stessa sostanza attiva della monoidrato.', aliasKey: 'creatina' },
  { id: 'creatina-kre-alkalyn', name: 'Creatina Kre-Alkalyn', category: 'creatina', description: 'Forma tamponata di creatina, proposta come più stabile a livello gastrico.', aliasKey: 'creatina' },
  { id: 'whey-concentrate', name: 'Proteine Whey Concentrate', category: 'proteine', description: 'Proteine del siero del latte concentrate: la forma più diffusa ed economica.', aliasKey: 'proteine', popular: true },
  { id: 'whey-isolate', name: 'Proteine Whey Isolate', category: 'proteine', description: 'Whey isolate, più pura e povera di lattosio/grassi rispetto al concentrato.', aliasKey: 'proteine', popular: true },
  { id: 'whey-hydro', name: 'Proteine Whey Hydro', category: 'proteine', description: 'Whey idrolizzata: pre-digerita per un assorbimento ancora più rapido.', aliasKey: 'proteine' },
  { id: 'caseine', name: 'Caseine', category: 'proteine', description: 'Proteina del latte a rilascio lento: spesso usata prima di un digiuno prolungato o di notte.', aliasKey: 'proteine' },
  { id: 'proteine-uovo', name: 'Proteine dell\'Uovo', category: 'proteine', description: 'Alternativa senza lattosio alle proteine del siero, ricavata da albume d\'uovo.', aliasKey: 'proteine' },
  { id: 'proteine-vegetali', name: 'Proteine Vegetali (Pisello, Riso, Soia)', category: 'proteine', description: 'Fonti proteiche vegetali, spesso combinate per un profilo aminoacidico più completo.', aliasKey: 'proteine' },
  { id: 'eaa', name: 'Aminoacidi Essenziali (EAA)', category: 'aminoacidi', description: 'I 9 aminoacidi che il corpo non produce da solo: profilo completo per la sintesi proteica.', aliasKey: 'aminoacidi', popular: true },
  { id: 'bcaa', name: 'BCAA', category: 'aminoacidi', description: 'I tre aminoacidi ramificati (leucina, isoleucina, valina), un sottoinsieme degli EAA.', aliasKey: 'aminoacidi', popular: true },
  { id: 'glutammina', name: 'Glutammina', category: 'aminoacidi', description: 'Aminoacido non essenziale, spesso associato a supporto intestinale e immunitario.', aliasKey: 'glutammina' },
  { id: 'beta-alanina', name: 'Beta-Alanina', category: 'performance', description: 'Precursore della carnosina muscolare: può ridurre la fatica percepita in sforzi intensi.', aliasKey: 'betaAlanina' },
  { id: 'citrullina-malato', name: 'Citrullina Malato', category: 'pre_workout', description: 'Supporta il flusso sanguigno e la performance in allenamento.', aliasKey: 'citrullina' },
  { id: 'l-arginina', name: 'L-Arginina', category: 'pre_workout', description: 'Precursore dell\'ossido nitrico, associato al supporto della vasodilatazione.' },
  { id: 'taurina', name: 'Taurina', category: 'performance', description: 'Spesso combinata con caffeina nei pre-workout, per il supporto alla performance.', aliasKey: 'taurina' },
  { id: 'l-carnitina', name: 'L-Carnitina', category: 'performance', description: 'Coinvolta nel trasporto degli acidi grassi come fonte energetica.' },
  { id: 'hmb', name: 'HMB', category: 'recupero', description: 'Metabolita della leucina, studiato per il supporto al recupero muscolare.' },
  { id: 'elettroliti', name: 'Elettroliti', category: 'recupero', description: 'Sali minerali persi con il sudore: aiutano l\'idratazione nei giorni di allenamento intenso.', aliasKey: 'elettroliti' },
  { id: 'maltodestrine', name: 'Maltodestrine', category: 'carboidrati', description: 'Carboidrato ad alto indice glicemico, spesso usato per il recupero delle scorte di glicogeno.' },
  { id: 'ciclodestrine', name: 'Ciclodestrine', category: 'carboidrati', description: 'Carboidrato a rapido svuotamento gastrico, proposto come alternativa alle maltodestrine.' },
  { id: 'destrosio', name: 'Destrosio', category: 'carboidrati', description: 'Zucchero semplice ad assorbimento rapido, spesso usato nel post-allenamento.' },
  { id: 'carboidrati-polvere', name: 'Carboidrati in polvere', category: 'carboidrati', description: 'Miscele di carboidrati pensate per l\'energia durante o dopo l\'allenamento.' },
  { id: 'gainer', name: 'Gainer', category: 'carboidrati', description: 'Integratore ipercalorico (carboidrati + proteine) per chi ha difficoltà ad aumentare di peso.' },
  { id: 'pre-workout', name: 'Pre-Workout', category: 'pre_workout', description: 'Miscela multi-ingrediente (spesso caffeina e altri stimolanti) per energia e focus in allenamento.', popular: true },
  { id: 'pump-booster', name: 'Pump Booster', category: 'pre_workout', description: 'Formulazioni senza stimolanti pensate per vasodilatazione e sensazione di "pump".' },
  { id: 'caffeina', name: 'Caffeina', category: 'pre_workout', description: 'Uno degli ergogenici più studiati per energia, concentrazione e performance.', aliasKey: 'caffeina', popular: true },
  { id: 'acetil-l-carnitina', name: 'Acetil L-Carnitina', category: 'performance', description: 'Forma acetilata della carnitina, associata anche a un possibile supporto cognitivo.' },
  { id: 'termogenico-multi-ingrediente', name: 'Termogenico (estratti vegetali + caffeina)', category: 'performance', description: 'Formula multi-ingrediente con estratti vegetali (es. tè verde, tribulus, maca) e caffeina, proposta per supportare metabolismo, energia e controllo del peso.' },
  { id: 'tirosina', name: 'Tirosina', category: 'pre_workout', description: 'Aminoacido precursore di dopamina e noradrenalina, associato al focus mentale.' },
  { id: 'colina', name: 'Colina', category: 'pre_workout', description: 'Nutriente coinvolto nella sintesi dell\'acetilcolina, associato a focus e funzione muscolare.' },
  { id: 'alpha-gpc', name: 'Alpha-GPC', category: 'pre_workout', description: 'Fonte di colina più biodisponibile, spesso usata nei pre-workout per il focus mentale.' },
  { id: 'nitrati-barbabietola', name: 'Nitrati (Succo di Barbabietola)', category: 'pre_workout', description: 'Fonte naturale di nitrati, associati al supporto della vasodilatazione e della performance.' },
  { id: 'omega-3', name: 'Omega-3', category: 'benessere_generale', description: 'Acidi grassi essenziali con possibile contributo al benessere cardiovascolare e generale.', aliasKey: 'omega3', popular: true },
  { id: 'olio-di-pesce', name: 'Olio di Pesce', category: 'benessere_generale', description: 'Fonte comune di omega-3 EPA e DHA.', aliasKey: 'omega3' },
  { id: 'vitamina-c', name: 'Vitamina C', category: 'vitamine', description: 'Antiossidante idrosolubile, coinvolto nel supporto del sistema immunitario.' },
  { id: 'vitamina-c-zinco', name: 'Vitamina C + Zinco', category: 'vitamine', description: 'Combinazione di vitamina C ad alto dosaggio e zinco in un\'unica capsula, comune per il supporto delle difese immunitarie.' },
  { id: 'vitamina-d3', name: 'Vitamina D3', category: 'vitamine', description: 'Spesso carente con bassa esposizione solare: supporto osseo e immunitario.', aliasKey: 'vitaminaD', popular: true },
  { id: 'vitamina-k2', name: 'Vitamina K2', category: 'vitamine', description: 'Spesso abbinata alla vitamina D3 per il metabolismo del calcio.' },
  { id: 'vitamine-gruppo-b', name: 'Vitamine del gruppo B', category: 'vitamine', description: 'Coinvolte nel metabolismo energetico di carboidrati, proteine e grassi.' },
  { id: 'vitamina-e', name: 'Vitamina E', category: 'vitamine', description: 'Antiossidante liposolubile, coinvolto nella protezione delle cellule dallo stress ossidativo.' },
  { id: 'vitamina-a', name: 'Vitamina A', category: 'vitamine', description: 'Coinvolta nella vista, nella funzione immunitaria e nella salute della pelle.' },
  { id: 'multivitaminico', name: 'Multivitaminico', category: 'vitamine', description: 'Combinazione di vitamine e minerali essenziali come "rete di sicurezza" nutrizionale.', aliasKey: 'multivitaminico', popular: true },
  { id: 'magnesio', name: 'Magnesio', category: 'minerali', description: 'Minerale coinvolto in centinaia di reazioni, incluse funzione muscolare e nervosa.', aliasKey: 'magnesio', popular: true },
  { id: 'zinco', name: 'Zinco', category: 'minerali', description: 'Minerale coinvolto nel sistema immunitario e nel metabolismo ormonale.' },
  { id: 'potassio', name: 'Potassio', category: 'minerali', description: 'Elettrolita chiave per la funzione muscolare e nervosa.' },
  { id: 'calcio', name: 'Calcio', category: 'minerali', description: 'Minerale essenziale per ossa, denti e contrazione muscolare.' },
  { id: 'ferro', name: 'Ferro', category: 'minerali', description: 'Coinvolto nel trasporto di ossigeno nel sangue: carenze comuni soprattutto nelle donne.' },
  { id: 'selenio', name: 'Selenio', category: 'minerali', description: 'Oligoelemento con funzione antiossidante, coinvolto nella funzione tiroidea.' },
  { id: 'ashwagandha', name: 'Ashwagandha', category: 'adattogeni', description: 'Adattogeno tradizionale, studiato per il supporto alla gestione dello stress.', popular: true },
  { id: 'rhodiola-rosea', name: 'Rhodiola Rosea', category: 'adattogeni', description: 'Adattogeno associato al supporto di energia percepita e resistenza alla fatica.' },
  { id: 'ginseng', name: 'Ginseng', category: 'adattogeni', description: 'Radice tradizionale associata a energia e supporto cognitivo.' },
  { id: 'curcumina', name: 'Curcumina', category: 'benessere_generale', description: 'Principio attivo della curcuma, studiato per le sue proprietà antinfiammatorie/antiossidanti.' },
  { id: 'collagene', name: 'Collagene', category: 'salute_articolare', description: 'Proteina strutturale, studiata per il supporto a tendini, articolazioni e pelle.', aliasKey: 'collagene', popular: true },
  { id: 'msm', name: 'MSM', category: 'salute_articolare', description: 'Composto solforato, spesso associato al supporto articolare insieme a glucosamina e condroitina.' },
  { id: 'glucosamina', name: 'Glucosamina', category: 'salute_articolare', description: 'Componente naturale della cartilagine, tra i più usati per il supporto articolare.' },
  { id: 'condroitina', name: 'Condroitina', category: 'salute_articolare', description: 'Spesso abbinata alla glucosamina per il supporto della cartilagine articolare.' },
  { id: 'probiotici', name: 'Probiotici', category: 'digestione', description: 'Batteri vivi benefici per l\'equilibrio della flora intestinale.' },
  { id: 'enzimi-digestivi', name: 'Enzimi Digestivi', category: 'digestione', description: 'Supportano la digestione di proteine, grassi e carboidrati.' },
  { id: 'fibre', name: 'Fibre', category: 'digestione', description: 'Supportano la regolarità intestinale e il senso di sazietà.' },
  { id: 'melatonina', name: 'Melatonina', category: 'sonno_recupero', description: 'Ormone naturale del sonno, tra i più usati per favorire l\'addormentamento.', aliasKey: 'melatonina', popular: true },
  { id: 'zma', name: 'ZMA', category: 'sonno_recupero', description: 'Combinazione di zinco, magnesio e vitamina B6, spesso assunta la sera.', aliasKey: 'zma' },
  { id: 'coenzima-q10', name: 'Coenzima Q10', category: 'benessere_generale', description: 'Antiossidante coinvolto nella produzione di energia cellulare.' },
  { id: 'nac', name: 'NAC (N-Acetilcisteina)', category: 'benessere_generale', description: 'Precursore del glutatione, il principale antiossidante prodotto dall\'organismo.' },
  { id: 'berberina', name: 'Berberina', category: 'benessere_generale', description: 'Composto vegetale studiato per il supporto al metabolismo glucidico.' },
  { id: 'spirulina', name: 'Spirulina', category: 'benessere_generale', description: 'Microalga ricca di proteine e antiossidanti, usata come integratore nutrizionale.' },
  { id: 'chlorella', name: 'Chlorella', category: 'benessere_generale', description: 'Microalga simile alla spirulina, ricca di clorofilla e nutrienti.' },
  { id: 'astaxantina', name: 'Astaxantina', category: 'benessere_generale', description: 'Carotenoide antiossidante, spesso estratto da microalghe.' },
  { id: 'resveratrolo', name: 'Resveratrolo', category: 'benessere_generale', description: 'Polifenolo antiossidante, presente naturalmente nell\'uva rossa.' },
];

// Nessun duplicato di id e nessuna categoria orfana: verificato anche da supplementCatalog.test.js,
// qui solo per uso interno (searchCatalog non dipende da questa invariante, ma vale la pena
// mantenerla vera man mano che il catalogo viene esteso).
export function findCatalogItem(id) {
  return SUPPLEMENT_CATALOG.find(item => item.id === id) || null;
}

export function itemsByCategory(categoryId) {
  return SUPPLEMENT_CATALOG.filter(item => item.category === categoryId);
}

// Ricerca semplice per nome o categoria: mai un match "intelligente" fuzzy che potrebbe restituire
// risultati sorprendenti — solo sottostringa, prevedibile per l'utente.
export function searchCatalog(query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return SUPPLEMENT_CATALOG;
  return SUPPLEMENT_CATALOG.filter(item =>
    item.name.toLowerCase().includes(q) || categoryLabel(item.category).toLowerCase().includes(q)
  );
}

const collator = new Intl.Collator('it', { sensitivity: 'base' });
export function sortCatalog(items, sortBy, favoriteIds) {
  const list = [...items];
  if (sortBy === 'alfabetico') {
    return list.sort((a, b) => collator.compare(a.name, b.name));
  }
  if (sortBy === 'popolari') {
    return list.sort((a, b) => (b.popular ? 1 : 0) - (a.popular ? 1 : 0) || collator.compare(a.name, b.name));
  }
  if (sortBy === 'preferiti') {
    const favSet = favoriteIds instanceof Set ? favoriteIds : new Set(favoriteIds || []);
    return list.sort((a, b) => (favSet.has(b.id) ? 1 : 0) - (favSet.has(a.id) ? 1 : 0) || collator.compare(a.name, b.name));
  }
  // 'categoria' (default): raggruppato per categoria nell'ordine di SUPPLEMENT_CATEGORIES, poi alfabetico
  const order = SUPPLEMENT_CATEGORIES.map(c => c.id);
  return list.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || collator.compare(a.name, b.name));
}

// Raggruppa una lista già filtrata in coppie [categoryId, items[]], nell'ordine di
// SUPPLEMENT_CATEGORIES — usato dalla vista "per categoria" del catalogo, dove ogni categoria
// presente compare come sezione con intestazione.
export function groupByCategory(items) {
  const order = SUPPLEMENT_CATEGORIES.map(c => c.id);
  const map = new Map();
  items.forEach(item => {
    if (!map.has(item.category)) map.set(item.category, []);
    map.get(item.category).push(item);
  });
  return [...map.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
}
