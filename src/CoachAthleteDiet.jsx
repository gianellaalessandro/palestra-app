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

function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  return toStr(dt);
}

export default function CoachAthleteDiet({ athleteId, athleteName, onClose }) {
  const today = toStr(new Date());
  const [date, setDate] = useState(today);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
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

  return () => { supabase.removeChannel(channel); };
}, [date]);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('food_log')
      .select('*')
      .eq('user_id', athleteId)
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
            {entries.map(e => (
              <div key={e.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '10px', padding: '12px' }}>
                <div style={{ fontSize: '14px', fontWeight: '600', marginBottom: '3px' }}>{e.food_name}</div>
                <div style={{ fontSize: '11px', display: 'flex', gap: '8px' }}>
                  <span style={{ color: '#ef4444' }}>{Math.round(e.kcal)} kcal</span>
                  <span style={{ color: '#ef4444' }}>P{e.protein}</span>
                  <span style={{ color: '#3b82f6' }}>C{e.carbs}</span>
                  <span style={{ color: '#f59e0b' }}>G{e.fat}</span>
                </div>
              </div>
            ))}
          </div>
        )}
        <div style={{ height: '40px' }} />
      </div>
    </div>
  );
}
