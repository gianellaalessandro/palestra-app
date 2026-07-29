import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Stessi campi richiesti lato client in src/DietTracker.jsx (OFF_FIELDS) — nutrienti completi
// più immagine, ingredienti, allergeni, Nutri-Score, gruppo NOVA.
const OFF_FIELDS = 'product_name,product_name_it,brands,quantity,serving_size,code,nutriments,image_front_url,ingredients_text,ingredients_text_it,allergens_tags,nutriscore_grade,nova_group';

// Le 14 categorie di allergeni la cui indicazione è obbligatoria per legge nell'UE (Reg. 1169/2011):
// stessa traduzione usata lato client, tenuta identica qui.
const ALLERGEN_LABELS: Record<string, string> = {
  gluten: 'Glutine', crustaceans: 'Crostacei', eggs: 'Uova', fish: 'Pesce', peanuts: 'Arachidi',
  soybeans: 'Soia', milk: 'Latte', nuts: 'Frutta a guscio', celery: 'Sedano', mustard: 'Senape',
  'sesame-seeds': 'Sesamo', 'sulphur-dioxide-and-sulphites': 'Anidride solforosa e solfiti',
  lupin: 'Lupini', molluscs: 'Molluschi',
};

function mapAllergenTags(tags: unknown): string[] | null {
  if (!Array.isArray(tags) || tags.length === 0) return null;
  const labels = tags.map((t: string) => {
    const key = t.replace(/^en:/, '');
    return ALLERGEN_LABELS[key] || key.replace(/-/g, ' ');
  });
  return [...new Set(labels)];
}

function convOrUndef(v: unknown, factor: number, decimals: number): number | undefined {
  if (v === undefined || v === null || v === '' || Number.isNaN(Number(v))) return undefined;
  const f = Math.pow(10, decimals);
  return Math.round(Number(v) * factor * f) / f;
}

// Mappa un prodotto Open Food Facts direttamente nello schema della tabella "products", pronto
// sia per l'upsert in cache sia per la risposta al client (che lo interpreta con la stessa
// mapCatalogRow usata per le righe già in catalogo — un solo formato, indipendente dalla fonte).
function mapOffToRow(pr: any, barcode: string) {
  const n = pr.nutriments || {};
  const name = (pr.product_name_it || pr.product_name || '').trim();
  const kcal = convOrUndef(n['energy-kcal_100g'] ?? n['energy-kcal'] ?? (n['energy_100g'] != null ? n['energy_100g'] / 4.184 : undefined), 1, 0);
  if (!name || kcal == null) return null;
  return {
    barcode,
    name,
    brand: pr.brands ? pr.brands.split(',')[0].trim() : null,
    image_url: pr.image_front_url || null,
    ingredients_text: (pr.ingredients_text_it || pr.ingredients_text || '').trim() || null,
    allergens: mapAllergenTags(pr.allergens_tags),
    nutriscore_grade: /^[a-e]$/.test(pr.nutriscore_grade || '') ? String(pr.nutriscore_grade).toUpperCase() : null,
    nova_group: [1, 2, 3, 4].includes(Number(pr.nova_group)) ? Number(pr.nova_group) : null,
    quantity: pr.quantity || null,
    serving_size: pr.serving_size || null,
    kcal,
    protein: convOrUndef(n.proteins_100g, 1, 1) ?? 0,
    carbs: convOrUndef(n.carbohydrates_100g, 1, 1) ?? 0,
    fat: convOrUndef(n.fat_100g, 1, 1) ?? 0,
    sugars: convOrUndef(n.sugars_100g, 1, 1) ?? null,
    saturated_fat: convOrUndef(n['saturated-fat_100g'], 1, 1) ?? null,
    fiber: convOrUndef(n.fiber_100g, 1, 1) ?? null,
    salt: convOrUndef(n.salt_100g, 1, 2) ?? null,
    source: 'off',
    updated_at: new Date().toISOString(),
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// Risolve un barcode scansionato: catalogo condiviso "products" prima (istantaneo), poi Open Food
// Facts come fallback, mettendo in cache l'eventuale risultato per la prossima scansione dello
// stesso codice da chiunque. Girare lato server permette di identificarsi a Open Food Facts con
// uno User-Agent (richiesto dalle loro linee guida) — impossibile da impostare con fetch() nel
// browser, che blocca la modifica di quell'header per sicurezza.
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { barcode } = await req.json();
    if (typeof barcode !== 'string' || !/^\d{8,14}$/.test(barcode)) {
      return jsonResponse({ error: 'barcode non valido' }, 400);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
    );

    const { data: cached } = await supabase.from('products').select('*').eq('barcode', barcode).maybeSingle();
    if (cached) return jsonResponse({ status: 'cache', product: cached });

    const offRes = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json?fields=${OFF_FIELDS}&lc=it`, {
      headers: { 'User-Agent': 'PalestraApp-ContaCalorie/1.0' },
    });
    const offData = await offRes.json();
    if (offData.status !== 1) return jsonResponse({ status: 'notfound', product: null });

    const row = mapOffToRow(offData.product, barcode);
    if (!row) return jsonResponse({ status: 'notfound', product: null });

    // Cache best-effort: se l'upsert fallisce (RLS, conflitto) il prodotto viene comunque
    // restituito al client, solo non resta salvato per la prossima volta.
    const { data: upserted } = await supabase.from('products').upsert(row, { onConflict: 'barcode' }).select('*').maybeSingle();

    return jsonResponse({ status: 'off', product: upserted || row });
  } catch (e) {
    return jsonResponse({ error: String((e as Error)?.message || e) }, 500);
  }
});
