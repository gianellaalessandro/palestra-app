import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from './supabase.js';

function toStr(d) {
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 10);
}

function fmtDate(s) {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

function fmtTime(iso) {
  try { return new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return toStr(dt);
}

export default function CoachAthleteDiet({ athleteId, athleteName, coachId, onClose }) {
  const today = toStr(new Date());
  const [date, setDate] = useState(today);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [shopSettings, setShopSettings] = useState(null);

  // Stesse impostazioni "Vai allo Shop" usate nel diario del cliente (DietTracker.jsx): qui
  // coachId è sempre il coach già loggato (questo componente è raggiungibile solo da lui), non va
  // ricavato dal profilo dell'atleta.
  useEffect(() => {
    if (!coachId) { setShopSettings(null); return; }
    supabase.from('product_link_settings').select('link_template, discount_code').eq('coach_id', coachId).maybeSingle()
      .then(({ data, error }) => {
        if (error) { console.error('Errore caricamento impostazioni shop:', error); return; }
        setShopSettings(data || null);
      });
  }, [coachId]);

  useEffect(() => {
  // Contatore di generazione invece di un semplice booleano "cancelled": un booleano protegge
  // solo dalle risposte in arrivo DOPO lo smontaggio dell'effetto (cambio giorno), ma non da due
  // ricariche innescate in rapida successione dallo STESSO effetto (es. due eventi realtime
  // ravvicinati) la cui risposta di rete arriva in ordine invertito.
  let generation = 0;
  const load = async () => {
    const myGeneration = ++generation;
    setLoading(true);
    const { data, error } = await supabase
      .from('food_log')
      .select('*')
      .eq('user_id', athleteId)
      .eq('log_date', date)
      .order('created_at', { ascending: true });
    if (myGeneration !== generation) return;
    if (error) console.error('Errore caricamento diario alimentare:', error);
    setEntries(data || []);
    setLoading(false);
  };
  load();

  const channel = supabase
    .channel(`realtime-diet-${athleteId}-${date}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'food_log',
      filter: `user_id=eq.${athleteId}`,
    }, () => load())
    .subscribe();

  return () => { generation = -1; supabase.removeChannel(channel); };
}, [date, athleteId]);

  const totals = useMemo(() => entries.reduce((a, e) => ({
    kcal: a.kcal + (Number(e.kcal) || 0),
    p: a.p + (Number(e.protein) || 0),
    c: a.c + (Number(e.carbs) || 0),
    f: a.f + (Number(e.fat) || 0),
    sugars: a.sugars + Number(e.sugars || 0),
    fiber: a.fiber + Number(e.fiber || 0),
  }), { kcal: 0, p: 0, c: 0, f: 0, sugars: 0, fiber: 0 }), [entries]);

  const macro = (label, val, color) => (
    <div style={{ flex: 1, textAlign: 'center' }}>
      <div style={{ fontSize: '18px', fontWeight: 'bold', color }}>{Math.round(val)}<span style={{ fontSize: '11px', color: '#a1a1aa' }}>g</span></div>
      <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', marginTop: '2px' }}>{label}</div>
    </div>
  );

  const isToday = date === today;

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', zIndex: 10001, fontFamily: 'Manrope, sans-serif', display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #27272a', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '18px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#ef4444', fontWeight: 'bold' }}>Diario alimentare</div>
          <div style={{ fontSize: '16px', fontWeight: 'bold' }}>{athleteName}</div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '8px 12px' }}>
          <button onClick={() => setDate(addDays(date, -1))} style={{ background: '#27272a', border: 'none', color: 'white', width: '34px', height: '34px', borderRadius: '8px', fontSize: '16px', cursor: 'pointer' }}>‹</button>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '14px', fontWeight: 'bold' }}>{isToday ? 'Oggi' : fmtDate(date)}</div>
            {isToday && <div style={{ fontSize: '10px', color: '#71717a' }}>{fmtDate(date)}</div>}
          </div>
          <button onClick={() => setDate(addDays(date, 1))} disabled={isToday} style={{ background: '#27272a', border: 'none', color: isToday ? '#3f3f46' : 'white', width: '34px', height: '34px', borderRadius: '8px', fontSize: '16px', cursor: isToday ? 'default' : 'pointer' }}>›</button>
        </div>

        <div style={{ background: 'linear-gradient(135deg, rgba(239,68,68,0.15) 0%, rgba(239,68,68,0.05) 100%)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '16px', padding: '20px', marginBottom: '20px' }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a1a1aa', marginBottom: '4px', textAlign: 'center' }}>Totale del giorno</div>
          <div style={{ textAlign: 'center', marginBottom: '14px' }}>
            <span style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '48px', lineHeight: 1, color: '#ef4444' }}>{Math.round(totals.kcal)}</span>
            <span style={{ fontSize: '14px', color: '#a1a1aa', marginLeft: '6px' }}>kcal</span>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {macro('Proteine', totals.p, '#ef4444')}
            {macro('Carboidrati', totals.c, '#3b82f6')}
            {macro('Grassi', totals.f, '#f59e0b')}
          </div>
          <div style={{ display: 'flex', gap: '10px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(255,255,255,0.08)', fontSize: '10px', color: '#a1a1aa', justifyContent: 'center' }}>
            <span>Zuccheri {Math.round(totals.sugars)}g</span>
            <span>Fibre {Math.round(totals.fiber)}g</span>
          </div>
        </div>

        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>
          Alimenti {entries.length > 0 && `(${entries.length})`}
        </div>
        {loading ? (
          <div style={{ color: '#71717a', fontSize: '13px', textAlign: 'center', padding: '20px' }}>Caricamento...</div>
        ) : entries.length === 0 ? (
          <div style={{ color: '#71717a', fontSize: '13px', textAlign: 'center', padding: '20px' }}>Nessun alimento registrato in questo giorno.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {entries.map(e => {
              const sodiumMg = e.salt != null ? Math.round(Number(e.salt) * 400) : null;
              return (
                <div key={e.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '3px' }}>
                    <div style={{ fontSize: '14px', fontWeight: '600', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.food_name}</div>
                    <div style={{ fontSize: '10px', color: '#71717a', flexShrink: 0 }}>{fmtTime(e.created_at)}</div>
                  </div>
                  <div style={{ fontSize: '11px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ color: '#ef4444' }}>{Math.round(e.kcal)} kcal</span>
                    <span style={{ color: '#ef4444' }}>P{e.protein}</span>
                    <span style={{ color: '#3b82f6' }}>C{e.carbs}</span>
                    <span style={{ color: '#f59e0b' }}>G{e.fat}</span>
                  </div>
                  {(e.sugars != null || e.saturated_fat != null || e.fiber != null || sodiumMg != null) && (
                    <div style={{ fontSize: '10px', color: '#52525b', marginTop: '2px' }}>
                      {[e.sugars != null && `zuccheri ${e.sugars}g`, e.saturated_fat != null && `saturi ${e.saturated_fat}g`, e.fiber != null && `fibre ${e.fiber}g`, sodiumMg != null && `sodio ${sodiumMg}mg`].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  {e.note && <div style={{ fontSize: '11px', color: '#93c5fd', marginTop: '3px', fontStyle: 'italic' }}>📝 {e.note}</div>}
                  {e.brand === 'One More Nutrition' && shopSettings?.link_template && (
                    <a href={shopSettings.link_template} target="_blank" rel="noopener noreferrer" style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginTop: '8px',
                      padding: '7px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)',
                      borderRadius: '8px', color: '#ef4444', fontSize: '11px', fontWeight: 'bold', textDecoration: 'none',
                    }}>
                      🛒 Vai allo Shop{shopSettings.discount_code && ` · codice ${shopSettings.discount_code}`}
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div style={{ height: '40px' }} />
      </div>
    </div>
  );
}
