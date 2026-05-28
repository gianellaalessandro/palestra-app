import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from './supabase.js';

// Valori per 100g: kcal, p=proteine, c=carboidrati, f=grassi
// Valori standard di riferimento (tabelle nutrizionali comuni)
const FOODS = [
  // Cereali, pane, pasta
  { n: 'Pasta di semola (cruda)', kcal: 353, p: 11, c: 71, f: 1.5 },
  { n: 'Pasta integrale (cruda)', kcal: 345, p: 13, c: 66, f: 2.5 },
  { n: 'Riso bianco (crudo)', kcal: 358, p: 6.7, c: 80, f: 0.4 },
  { n: 'Riso integrale (crudo)', kcal: 357, p: 7.5, c: 77, f: 2.5 },
  { n: 'Pane bianco', kcal: 271, p: 8.6, c: 56, f: 0.5 },
  { n: 'Pane integrale', kcal: 224, p: 7.5, c: 48, f: 1.3 },
  { n: 'Pane di segale', kcal: 259, p: 9, c: 48, f: 3.3 },
  { n: 'Fette biscottate', kcal: 408, p: 11, c: 79, f: 6 },
  { n: 'Crackers', kcal: 428, p: 9, c: 70, f: 12 },
  { n: 'Avena / fiocchi', kcal: 389, p: 16.9, c: 66, f: 6.9 },
  { n: 'Cornflakes', kcal: 361, p: 7, c: 84, f: 0.9 },
  { n: 'Farina 00', kcal: 343, p: 11, c: 72, f: 1 },
  { n: 'Cous cous (crudo)', kcal: 376, p: 13, c: 77, f: 0.6 },
  { n: 'Polenta (farina di mais)', kcal: 362, p: 8.7, c: 76, f: 2.7 },
  { n: 'Gnocchi di patate', kcal: 159, p: 3.6, c: 33, f: 1 },
  { n: 'Pizza margherita', kcal: 271, p: 11, c: 33, f: 10 },
  { n: 'Piadina', kcal: 300, p: 8, c: 50, f: 8 },
  { n: 'Biscotti secchi', kcal: 416, p: 7, c: 75, f: 10 },
  // Carni bianche
  { n: 'Petto di pollo', kcal: 110, p: 23, c: 0, f: 1.5 },
  { n: 'Coscia di pollo', kcal: 120, p: 19, c: 0, f: 5 },
  { n: 'Sovracoscia di pollo', kcal: 130, p: 18, c: 0, f: 6 },
  { n: 'Ali di pollo', kcal: 200, p: 18, c: 0, f: 14 },
  { n: 'Pollo intero con pelle', kcal: 190, p: 18, c: 0, f: 13 },
  { n: 'Petto di tacchino', kcal: 107, p: 24, c: 0, f: 1 },
  { n: 'Fesa di tacchino', kcal: 110, p: 22, c: 0, f: 2 },
  { n: 'Coscia di tacchino', kcal: 130, p: 20, c: 0, f: 5 },
  { n: 'Coniglio', kcal: 118, p: 22, c: 0, f: 3.5 },
  { n: 'Faraona', kcal: 158, p: 23, c: 0, f: 7 },
  { n: 'Cappone', kcal: 200, p: 20, c: 0, f: 13 },
  { n: "Petto d'anatra (senza pelle)", kcal: 130, p: 18, c: 0, f: 6 },
  { n: 'Anatra con pelle', kcal: 290, p: 16, c: 0, f: 25 },
  // Carni rosse
  { n: 'Manzo magro', kcal: 130, p: 21, c: 0, f: 5 },
  { n: 'Filetto di manzo', kcal: 127, p: 22, c: 0, f: 4 },
  { n: 'Controfiletto / bistecca', kcal: 140, p: 22, c: 0, f: 6 },
  { n: 'Costata di manzo', kcal: 250, p: 19, c: 0, f: 19 },
  { n: 'Tagliata di manzo', kcal: 140, p: 22, c: 0, f: 6 },
  { n: 'Macinato di manzo', kcal: 200, p: 19, c: 0, f: 14 },
  { n: 'Hamburger di manzo', kcal: 220, p: 18, c: 0, f: 16 },
  { n: 'Vitello', kcal: 107, p: 21, c: 0, f: 2.5 },
  { n: 'Agnello', kcal: 160, p: 18, c: 0, f: 9 },
  { n: 'Capretto', kcal: 122, p: 19, c: 0, f: 5 },
  { n: 'Cavallo', kcal: 110, p: 21, c: 0, f: 2.5 },
  { n: 'Fegato di vitello', kcal: 130, p: 20, c: 4, f: 4 },
  // Maiale
  { n: 'Maiale (lonza)', kcal: 146, p: 21, c: 0, f: 7 },
  { n: 'Filetto di maiale', kcal: 120, p: 21, c: 0, f: 4 },
  { n: 'Costine di maiale', kcal: 280, p: 17, c: 0, f: 23 },
  { n: 'Salsiccia', kcal: 300, p: 15, c: 1, f: 26 },
  { n: 'Pancetta', kcal: 460, p: 12, c: 0, f: 45 },
  // Salumi
  { n: 'Bresaola', kcal: 151, p: 32, c: 0, f: 2 },
  { n: 'Prosciutto crudo', kcal: 268, p: 26, c: 0, f: 18 },
  { n: 'Prosciutto cotto', kcal: 215, p: 20, c: 1, f: 14 },
  { n: 'Speck', kcal: 290, p: 28, c: 0, f: 20 },
  { n: 'Mortadella', kcal: 317, p: 15, c: 1, f: 28 },
  { n: 'Salame', kcal: 425, p: 26, c: 1, f: 35 },
  { n: 'Wurstel', kcal: 270, p: 12, c: 3, f: 24 },
  // Pesce
  { n: 'Tonno fresco', kcal: 144, p: 23, c: 0, f: 5 },
  { n: 'Tonno in scatola (naturale)', kcal: 103, p: 25, c: 0, f: 0.8 },
  { n: "Tonno sott'olio (sgocciolato)", kcal: 190, p: 25, c: 0, f: 10 },
  { n: 'Salmone', kcal: 185, p: 20, c: 0, f: 12 },
  { n: 'Salmone affumicato', kcal: 147, p: 20, c: 0, f: 7 },
  { n: 'Merluzzo / nasello', kcal: 71, p: 17, c: 0, f: 0.3 },
  { n: 'Baccala (ammollato)', kcal: 105, p: 23, c: 0, f: 1 },
  { n: 'Stoccafisso', kcal: 92, p: 21, c: 0, f: 1 },
  { n: 'Orata', kcal: 121, p: 20, c: 0, f: 4 },
  { n: 'Branzino / spigola', kcal: 82, p: 17, c: 0, f: 1.5 },
  { n: 'Trota', kcal: 119, p: 18, c: 0, f: 5 },
  { n: 'Sogliola', kcal: 86, p: 17, c: 0, f: 1.5 },
  { n: 'Platessa', kcal: 86, p: 17, c: 0, f: 1.5 },
  { n: 'Pesce spada', kcal: 121, p: 20, c: 0, f: 4 },
  { n: 'Sgombro', kcal: 170, p: 19, c: 0, f: 11 },
  { n: 'Sardine', kcal: 130, p: 21, c: 0, f: 5 },
  { n: 'Acciughe / alici', kcal: 96, p: 17, c: 0, f: 2.6 },
  { n: 'Aringa', kcal: 158, p: 18, c: 0, f: 9 },
  { n: 'Dentice', kcal: 100, p: 19, c: 0, f: 2.5 },
  { n: 'Cernia', kcal: 92, p: 19, c: 0, f: 1.5 },
  { n: 'Triglia', kcal: 123, p: 18, c: 0, f: 5.5 },
  { n: 'Rana pescatrice (coda di rospo)', kcal: 76, p: 15, c: 0, f: 1.5 },
  // Frutti di mare e crostacei
  { n: 'Gamberi', kcal: 71, p: 13, c: 0, f: 1 },
  { n: 'Gamberetti', kcal: 71, p: 13, c: 0, f: 1 },
  { n: 'Scampi', kcal: 71, p: 15, c: 0, f: 1 },
  { n: 'Aragosta', kcal: 90, p: 19, c: 0, f: 1 },
  { n: 'Granchio', kcal: 84, p: 18, c: 0, f: 1 },
  { n: 'Calamari', kcal: 92, p: 16, c: 3, f: 1.5 },
  { n: 'Polpo', kcal: 82, p: 15, c: 2, f: 1 },
  { n: 'Seppia', kcal: 79, p: 14, c: 1, f: 1.5 },
  { n: 'Cozze', kcal: 86, p: 12, c: 4, f: 2 },
  { n: 'Vongole', kcal: 72, p: 13, c: 2, f: 1 },
  { n: 'Surimi', kcal: 99, p: 8, c: 14, f: 1 },
  // Uova e latticini
  { n: 'Uovo intero', kcal: 143, p: 13, c: 0.7, f: 9.5 },
  { n: 'Albume', kcal: 52, p: 11, c: 0.7, f: 0.2 },
  { n: 'Latte intero', kcal: 64, p: 3.3, c: 4.9, f: 3.6 },
  { n: 'Latte parz. scremato', kcal: 46, p: 3.3, c: 5, f: 1.5 },
  { n: 'Yogurt bianco intero', kcal: 61, p: 3.5, c: 4.7, f: 3.3 },
  { n: 'Yogurt greco', kcal: 97, p: 9, c: 4, f: 5 },
  { n: 'Yogurt magro', kcal: 36, p: 3.3, c: 5, f: 0.1 },
  { n: 'Mozzarella', kcal: 253, p: 19, c: 1, f: 19 },
  { n: 'Parmigiano', kcal: 392, p: 33, c: 0, f: 28 },
  { n: 'Grana', kcal: 398, p: 33, c: 0, f: 29 },
  { n: 'Ricotta', kcal: 146, p: 8.8, c: 4, f: 11 },
  { n: 'Fiocchi di latte', kcal: 98, p: 11, c: 3.4, f: 4 },
  { n: 'Burro', kcal: 758, p: 0.8, c: 1, f: 83 },
  // Legumi
  { n: 'Lenticchie (cotte)', kcal: 116, p: 9, c: 20, f: 0.4 },
  { n: 'Ceci (cotti)', kcal: 164, p: 9, c: 27, f: 2.6 },
  { n: 'Fagioli (cotti)', kcal: 91, p: 6.4, c: 17, f: 0.5 },
  { n: 'Piselli', kcal: 81, p: 5.4, c: 14, f: 0.4 },
  { n: 'Fave', kcal: 72, p: 5.5, c: 11, f: 0.6 },
  { n: 'Edamame', kcal: 121, p: 12, c: 9, f: 5 },
  // Verdure
  { n: 'Patate', kcal: 77, p: 2, c: 17, f: 0.1 },
  { n: 'Patata dolce', kcal: 86, p: 1.6, c: 20, f: 0.1 },
  { n: 'Pomodoro', kcal: 18, p: 0.9, c: 3.5, f: 0.2 },
  { n: 'Zucchine', kcal: 17, p: 1.2, c: 3, f: 0.3 },
  { n: 'Spinaci', kcal: 23, p: 2.9, c: 3.6, f: 0.4 },
  { n: 'Broccoli', kcal: 34, p: 2.8, c: 7, f: 0.4 },
  { n: 'Insalata / lattuga', kcal: 15, p: 1.4, c: 2.9, f: 0.2 },
  { n: 'Carote', kcal: 41, p: 0.9, c: 10, f: 0.2 },
  { n: 'Peperoni', kcal: 26, p: 1, c: 6, f: 0.3 },
  { n: 'Melanzane', kcal: 25, p: 1, c: 6, f: 0.2 },
  { n: 'Cipolla', kcal: 40, p: 1.1, c: 9, f: 0.1 },
  { n: 'Funghi', kcal: 22, p: 3.1, c: 3.3, f: 0.3 },
  // Frutta
  { n: 'Banana', kcal: 89, p: 1.1, c: 23, f: 0.3 },
  { n: 'Mela', kcal: 52, p: 0.3, c: 14, f: 0.2 },
  { n: 'Pera', kcal: 57, p: 0.4, c: 15, f: 0.1 },
  { n: 'Arancia', kcal: 47, p: 0.9, c: 12, f: 0.1 },
  { n: 'Fragole', kcal: 32, p: 0.7, c: 7.7, f: 0.3 },
  { n: 'Kiwi', kcal: 61, p: 1.1, c: 15, f: 0.5 },
  { n: 'Uva', kcal: 69, p: 0.7, c: 18, f: 0.2 },
  { n: 'Ananas', kcal: 50, p: 0.5, c: 13, f: 0.1 },
  { n: 'Anguria', kcal: 30, p: 0.6, c: 8, f: 0.2 },
  { n: 'Pesca', kcal: 39, p: 0.9, c: 10, f: 0.3 },
  { n: 'Avocado', kcal: 160, p: 2, c: 9, f: 15 },
  // Frutta secca e semi
  { n: 'Mandorle', kcal: 579, p: 21, c: 22, f: 50 },
  { n: 'Noci', kcal: 654, p: 15, c: 14, f: 65 },
  { n: 'Nocciole', kcal: 628, p: 15, c: 17, f: 61 },
  { n: 'Arachidi', kcal: 567, p: 26, c: 16, f: 49 },
  { n: 'Pistacchi', kcal: 560, p: 20, c: 28, f: 45 },
  { n: 'Burro di arachidi', kcal: 588, p: 25, c: 20, f: 50 },
  // Condimenti, dolci, integratori
  { n: "Olio d'oliva", kcal: 884, p: 0, c: 0, f: 100 },
  { n: 'Zucchero', kcal: 387, p: 0, c: 100, f: 0 },
  { n: 'Miele', kcal: 304, p: 0.3, c: 82, f: 0 },
  { n: 'Marmellata', kcal: 250, p: 0.5, c: 60, f: 0.1 },
  { n: 'Cioccolato fondente', kcal: 546, p: 8, c: 46, f: 31 },
  { n: 'Cioccolato al latte', kcal: 535, p: 8, c: 59, f: 30 },
  { n: 'Proteine in polvere (whey)', kcal: 380, p: 80, c: 8, f: 5 },
];

function todayStr() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 10);
}

function fmtDate(s) {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

export default function DietTracker({ userId, onClose }) {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [grams, setGrams] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [custom, setCustom] = useState({ name: '', kcal: '', p: '', c: '', f: '' });

  const date = todayStr();

  useEffect(() => { loadEntries(); }, []);

  const loadEntries = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('food_log')
      .select('*')
      .eq('user_id', userId)
      .eq('log_date', date)
      .order('created_at', { ascending: true });
    setEntries(data || []);
    setLoading(false);
  };

  const totals = useMemo(() => entries.reduce((a, e) => ({
    kcal: a.kcal + Number(e.kcal),
    p: a.p + Number(e.protein),
    c: a.c + Number(e.carbs),
    f: a.f + Number(e.fat),
  }), { kcal: 0, p: 0, c: 0, f: 0 }), [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return FOODS.filter(food => food.n.toLowerCase().includes(q)).slice(0, 8);
  }, [query]);

  const preview = useMemo(() => {
    if (!selected || !grams) return null;
    const g = parseFloat(grams);
    if (!g || g <= 0) return null;
    const r = g / 100;
    return {
      kcal: Math.round(selected.kcal * r),
      p: Math.round(selected.p * r * 10) / 10,
      c: Math.round(selected.c * r * 10) / 10,
      f: Math.round(selected.f * r * 10) / 10,
    };
  }, [selected, grams]);

  const addEntry = async () => {
    if (!selected || !preview) return;
    setSaving(true);
    await supabase.from('food_log').insert({
      user_id: userId,
      log_date: date,
      food_name: selected.n + ' (' + grams + 'g)',
      grams: parseFloat(grams),
      kcal: preview.kcal,
      protein: preview.p,
      carbs: preview.c,
      fat: preview.f,
    });
    setSelected(null); setGrams(''); setQuery(''); setSaving(false);
    loadEntries();
  };

  const addCustom = async () => {
    const k = parseFloat(custom.kcal) || 0;
    if (!custom.name.trim() || k <= 0) return;
    setSaving(true);
    await supabase.from('food_log').insert({
      user_id: userId,
      log_date: date,
      food_name: custom.name.trim(),
      grams: 0,
      kcal: k,
      protein: parseFloat(custom.p) || 0,
      carbs: parseFloat(custom.c) || 0,
      fat: parseFloat(custom.f) || 0,
    });
    setCustom({ name: '', kcal: '', p: '', c: '', f: '' });
    setShowCustom(false); setSaving(false);
    loadEntries();
  };

  const deleteEntry = async (id) => {
    await supabase.from('food_log').delete().eq('id', id);
    loadEntries();
  };

  const macro = (label, val, color) => (
    <div style={{ flex: 1, textAlign: 'center' }}>
      <div style={{ fontSize: '18px', fontWeight: 'bold', color }}>{Math.round(val)}<span style={{ fontSize: '11px', color: '#a1a1aa' }}>g</span></div>
      <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', marginTop: '2px' }}>{label}</div>
    </div>
  );

  const inputStyle = { width: '100%', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '8px', padding: '10px 12px', color: 'white', fontSize: '14px', outline: 'none', boxSizing: 'border-box' };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', zIndex: 10000, fontFamily: 'Manrope, sans-serif', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #27272a', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '18px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '16px', fontWeight: 'bold', letterSpacing: '0.05em' }}>🍎 LA MIA DIETA</div>
          <div style={{ fontSize: '11px', color: '#a1a1aa' }}>Oggi · {fmtDate(date)}</div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
        <div style={{ background: 'linear-gradient(135deg, rgba(239,68,68,0.15) 0%, rgba(239,68,68,0.05) 100%)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '16px', padding: '20px', marginBottom: '20px' }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a1a1aa', marginBottom: '4px', textAlign: 'center' }}>Totale di oggi</div>
          <div style={{ textAlign: 'center', marginBottom: '14px' }}>
            <span style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '48px', lineHeight: 1, color: '#ef4444' }}>{Math.round(totals.kcal)}</span>
            <span style={{ fontSize: '14px', color: '#a1a1aa', marginLeft: '6px' }}>kcal</span>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {macro('Proteine', totals.p, '#ef4444')}
            {macro('Carboidrati', totals.c, '#3b82f6')}
            {macro('Grassi', totals.f, '#f59e0b')}
          </div>
        </div>

        {!showCustom && (
          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>Aggiungi un alimento</div>
            <input
              value={query}
              onChange={e => { setQuery(e.target.value); setSelected(null); }}
              placeholder="🔍 Cerca cibo (es. pollo, pasta...)"
              style={inputStyle}
            />

            {filtered.length > 0 && !selected && (
              <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {filtered.map((food, i) => (
                  <button key={i} onClick={() => { setSelected(food); setGrams(''); }} style={{ textAlign: 'left', background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', color: 'white', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '14px' }}>{food.n}</span>
                    <span style={{ fontSize: '11px', color: '#71717a' }}>{food.kcal} kcal/100g</span>
                  </button>
                ))}
              </div>
            )}
            {query.trim() && filtered.length === 0 && !selected && (
              <div style={{ marginTop: '8px', fontSize: '12px', color: '#71717a', padding: '8px' }}>
                Nessun cibo trovato. Usa "Cibo non in lista" qui sotto 👇
              </div>
            )}

            {selected && (
              <div style={{ marginTop: '10px', background: '#18181b', border: '1px solid #3f3f46', borderRadius: '12px', padding: '16px' }}>
                <div style={{ fontSize: '15px', fontWeight: 'bold', marginBottom: '12px' }}>{selected.n}</div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px' }}>
                  <input
                    type="number"
                    value={grams}
                    onChange={e => setGrams(e.target.value)}
                    placeholder="Grammi"
                    autoFocus
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <span style={{ fontSize: '13px', color: '#a1a1aa' }}>grammi</span>
                </div>
                {preview && (
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', fontSize: '12px' }}>
                    <span style={{ color: '#ef4444' }}>{preview.kcal} kcal</span>
                    <span style={{ color: '#71717a' }}>·</span>
                    <span style={{ color: '#ef4444' }}>P {preview.p}g</span>
                    <span style={{ color: '#3b82f6' }}>C {preview.c}g</span>
                    <span style={{ color: '#f59e0b' }}>G {preview.f}g</span>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => { setSelected(null); setGrams(''); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
                  <button onClick={addEntry} disabled={!preview || saving} style={{ flex: 2, padding: '10px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', opacity: (!preview || saving) ? 0.4 : 1 }}>Aggiungi</button>
                </div>
              </div>
            )}

            {!selected && (
              <button onClick={() => setShowCustom(true)} style={{ marginTop: '10px', width: '100%', padding: '12px', background: 'transparent', border: '1px dashed #3f3f46', borderRadius: '10px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>
                + Cibo non in lista (a mano)
              </button>
            )}
          </div>
        )}

        {showCustom && (
          <div style={{ marginBottom: '20px', background: '#18181b', border: '1px solid #3f3f46', borderRadius: '12px', padding: '16px' }}>
            <div style={{ fontSize: '13px', fontWeight: 'bold', marginBottom: '12px' }}>Cibo non in lista</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <input value={custom.name} onChange={e => setCustom({ ...custom, name: e.target.value })} placeholder="Nome cibo (es. Barretta proteica)" style={inputStyle} />
              <input type="number" value={custom.kcal} onChange={e => setCustom({ ...custom, kcal: e.target.value })} placeholder="Calorie (kcal)" style={inputStyle} />
              <div style={{ display: 'flex', gap: '8px' }}>
                <input type="number" value={custom.p} onChange={e => setCustom({ ...custom, p: e.target.value })} placeholder="Proteine g" style={inputStyle} />
                <input type="number" value={custom.c} onChange={e => setCustom({ ...custom, c: e.target.value })} placeholder="Carbo g" style={inputStyle} />
                <input type="number" value={custom.f} onChange={e => setCustom({ ...custom, f: e.target.value })} placeholder="Grassi g" style={inputStyle} />
              </div>
              <div style={{ fontSize: '10px', color: '#71717a' }}>Scrivi i valori della porzione che hai mangiato.</div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                <button onClick={() => { setShowCustom(false); setCustom({ name: '', kcal: '', p: '', c: '', f: '' }); }} style={{ flex: 1, padding: '10px', background: '#27272a', border: 'none', borderRadius: '8px', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
                <button onClick={addCustom} disabled={saving} style={{ flex: 2, padding: '10px', background: '#ef4444', border: 'none', borderRadius: '8px', color: 'white', fontSize: '13px', fontWeight: 'bold', cursor: 'pointer', opacity: saving ? 0.4 : 1 }}>Aggiungi</button>
              </div>
            </div>
          </div>
        )}

        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>
          Mangiato oggi {entries.length > 0 && `(${entries.length})`}
        </div>
        {loading ? (
          <div style={{ color: '#71717a', fontSize: '13px', textAlign: 'center', padding: '20px' }}>Caricamento...</div>
        ) : entries.length === 0 ? (
          <div style={{ color: '#71717a', fontSize: '13px', textAlign: 'center', padding: '20px' }}>Niente ancora. Aggiungi il primo cibo qui sopra! 💪</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {entries.map(e => (
              <div key={e.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: '600', marginBottom: '3px' }}>{e.food_name}</div>
                  <div style={{ fontSize: '11px', display: 'flex', gap: '8px' }}>
                    <span style={{ color: '#ef4444' }}>{Math.round(e.kcal)} kcal</span>
                    <span style={{ color: '#ef4444' }}>P{e.protein}</span>
                    <span style={{ color: '#3b82f6' }}>C{e.carbs}</span>
                    <span style={{ color: '#f59e0b' }}>G{e.fat}</span>
                  </div>
                </div>
                <button onClick={() => deleteEntry(e.id)} style={{ background: '#27272a', border: 'none', borderRadius: '6px', color: '#fca5a5', fontSize: '14px', cursor: 'pointer', padding: '6px 10px', flexShrink: 0 }}>🗑</button>
              </div>
            ))}
          </div>
        )}
        <div style={{ height: '40px' }} />
      </div>
    </div>
  );
}
