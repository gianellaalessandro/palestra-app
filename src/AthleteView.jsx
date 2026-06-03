import React, { useContext, useState, useEffect } from 'react';
import { UserContext } from './AuthGate.jsx';
import { supabase } from './supabase.js';
import DietTracker from './DietTracker.jsx';
import { X, Plus, Save, Play } from 'lucide-react';

// ---------- HELPERS ----------
function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------- GRAFICO DONUT ----------
function DonutChart({ fat }) {
  const f = Number(fat) || 0;
  const l = Math.max(0, Math.round((100 - f) * 10) / 10);
  const size = 180, stroke = 26, r = (size - stroke) / 2;
  const cx = size / 2, cy = size / 2, circ = 2 * Math.PI * r;
  const fatLen = (f / 100) * circ;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#27272a" strokeWidth={stroke} />
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#ef4444" strokeWidth={stroke}
            strokeDasharray={`${fatLen} ${circ - fatLen}`} strokeLinecap="round" />
        </svg>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '44px', lineHeight: 1, color: '#ef4444' }}>{f}%</div>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a' }}>grasso</div>
        </div>
      </div>
      <div style={{ marginTop: '16px', display: 'flex', gap: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#ef4444' }} />
          <span style={{ fontSize: '12px', color: '#d4d4d8' }}>Grassa {f}%</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#52525b' }} />
          <span style={{ fontSize: '12px', color: '#d4d4d8' }}>Magra {l}%</span>
        </div>
      </div>
    </div>
  );
}

// ---------- GRAFICO ANDAMENTO PESO ----------
function WeightChart({ rows }) {
  const data = [...rows].reverse().filter(r => r.weight !== null && r.weight !== undefined && r.weight !== '');
  if (data.length < 2) return null;
  const w = 300, h = 120, pad = 12;
  const weights = data.map(r => Number(r.weight));
  const min = Math.min(...weights), max = Math.max(...weights), range = max - min || 1;
  const points = data.map((r, i) => ({
    x: pad + (i / (data.length - 1)) * (w - 2 * pad),
    y: pad + (1 - (Number(r.weight) - min) / range) * (h - 2 * pad),
  }));
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${h} L ${points[0].x} ${h} Z`;
  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px', marginBottom: '16px' }}>
      <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>ANDAMENTO PESO</div>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ display: 'block' }}>
        <defs>
          <linearGradient id="weightGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#weightGrad)" />
        <path d={linePath} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3.5" fill="#ef4444" />)}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', fontSize: '11px', color: '#71717a' }}>
        <span>{weights[0]} kg</span><span>{weights[weights.length - 1]} kg</span>
      </div>
    </div>
  );
}

// ---------- CIRCONFERENZE ----------
function CircProgress({ items }) {
  if (!items || items.length === 0) return null;
  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px', marginBottom: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '14px' }}>
        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', fontWeight: 'bold' }}>CIRCONFERENZE</div>
        <div style={{ fontSize: '10px', color: '#52525b' }}>vs misura precedente</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {items.map((c, i) => {
          const hasPrev = c.diff !== null;
          const isGood = hasPrev && c.diff !== 0 && ((c.goodDirection === 'down' && c.diff < 0) || (c.goodDirection === 'up' && c.diff > 0));
          let arrow = '0 cm';
          if (hasPrev && c.diff > 0) arrow = `+${c.diff} cm`;
          else if (hasPrev && c.diff < 0) arrow = `${c.diff} cm`;
          else if (!hasPrev) arrow = '—';
          const isSame = hasPrev && c.diff === 0;
          let pillColor = '#ef4444', pillBg = 'rgba(239,68,68,0.12)';
          if (isGood) { pillColor = '#22c55e'; pillBg = 'rgba(34,197,94,0.12)'; }
          else if (isSame || !hasPrev) { pillColor = '#52525b'; pillBg = 'rgba(0,0,0,0.4)'; }
          return (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: i < items.length - 1 ? '1px solid #27272a' : 'none' }}>
              <span style={{ fontSize: '13px', color: '#d4d4d8' }}>{c.label}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontSize: '15px', fontWeight: 'bold' }}>{c.value} cm</span>
                <span style={{ fontSize: '12px', fontWeight: 'bold', color: pillColor, background: pillBg, padding: '3px 8px', borderRadius: '6px', minWidth: '54px', textAlign: 'center' }}>{arrow}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- PROGRESSI ----------
function ProgressView({ athleteId, onClose }) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const load = async () => {
      if (!athleteId) { setLoading(false); return; }
      const { data, error } = await supabase.from('measurements').select('*').eq('athlete_id', athleteId).order('date', { ascending: false });
      if (error) console.error('Errore caricamento misurazioni:', error);
      setRows(data || []);
      setLoading(false);
    };
    load();
  }, [athleteId]);
  const latest = rows[0], previous = rows[1];
  const fmt = (v, unit) => (v === null || v === undefined || v === '' ? '—' : `${v}${unit || ''}`);
  const fmtDate = (d) => { if (!d) return ''; try { return new Date(d).toLocaleDateString('it-IT', { day: '2-digit', month: 'long', year: 'numeric' }); } catch { return d; } };
  const bigCards = latest ? [
    { label: 'PESO', value: fmt(latest.weight, ' kg') },
    { label: 'BMI', value: fmt(latest.bmi) },
    { label: 'MASSA GRASSA', value: fmt(latest.fat_mass, ' %') },
    { label: 'MASSA MAGRA', value: fmt(latest.lean_mass, ' kg') },
  ] : [];
  const circDefs = [
    { label: 'Petto', field: 'chest', goodDirection: 'up' },
    { label: 'Vita', field: 'waist', goodDirection: 'down' },
    { label: 'Fianchi', field: 'hips', goodDirection: 'down' },
    { label: 'Addome', field: 'abdomen', goodDirection: 'down' },
    { label: 'Collo', field: 'neck', goodDirection: 'down' },
    { label: 'Spalle', field: 'shoulders', goodDirection: 'up' },
    { label: 'Braccio dx', field: 'right_arm', goodDirection: 'up' },
    { label: 'Braccio sx', field: 'left_arm', goodDirection: 'up' },
    { label: 'Coscia dx', field: 'right_thigh', goodDirection: 'up' },
    { label: 'Coscia sx', field: 'left_thigh', goodDirection: 'up' },
  ];
  const circonferenze = latest ? circDefs.filter(d => latest[d.field] !== null && latest[d.field] !== undefined && latest[d.field] !== '').map(d => {
    const cur = Number(latest[d.field]);
    let diff = null;
    if (previous && previous[d.field] !== null && previous[d.field] !== undefined && previous[d.field] !== '') {
      diff = Math.round((cur - Number(previous[d.field])) * 10) / 10;
    }
    return { label: d.label, value: cur, diff, goodDirection: d.goodDirection };
  }) : [];
  const hasFat = latest && latest.fat_mass !== null && latest.fat_mass !== undefined && latest.fat_mass !== '';
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', zIndex: 50, overflowY: 'auto', paddingBottom: '60px' }}>
      <div style={{ padding: '20px' }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '16px', padding: 0 }}>← Indietro</button>
        <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '40px', lineHeight: 1, margin: '0 0 4px' }}>I MIEI PROGRESSI</h1>
        <p style={{ fontSize: '12px', color: '#71717a', margin: '0 0 24px' }}>{latest ? `Ultima misurazione: ${fmtDate(latest.date || latest.created_at)}` : 'Le tue misurazioni'}</p>
        {loading && <div style={{ textAlign: 'center', padding: '40px', color: '#71717a', fontSize: '13px' }}>Caricamento…</div>}
        {!loading && rows.length === 0 && (
          <div style={{ textAlign: 'center', padding: '48px 20px', border: '1px dashed #27272a', borderRadius: '16px' }}>
            <div style={{ fontSize: '36px', marginBottom: '12px' }}>📊</div>
            <div style={{ fontSize: '14px', color: '#a1a1aa' }}>Nessuna misurazione ancora</div>
            <div style={{ fontSize: '12px', color: '#52525b', marginTop: '4px' }}>Il tuo coach inserirà le tue misurazioni</div>
          </div>
        )}
        {!loading && latest && (
          <>
            {hasFat && (
              <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '20px', marginBottom: '16px' }}>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '8px', fontWeight: 'bold' }}>COMPOSIZIONE CORPOREA</div>
                <DonutChart fat={latest.fat_mass} />
              </div>
            )}
            <WeightChart rows={rows} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '24px' }}>
              {bigCards.map((c, i) => (
                <div key={i} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px' }}>
                  <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', marginBottom: '6px' }}>{c.label}</div>
                  <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '32px', lineHeight: 1 }}>{c.value}</div>
                </div>
              ))}
            </div>
            <CircProgress items={circonferenze} />
            {rows.length > 1 && (
              <div>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>STORICO</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {rows.map((r, i) => (
                    <div key={r.id || i} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ fontSize: '12px', color: '#a1a1aa' }}>{fmtDate(r.date || r.created_at)}</div>
                      <div style={{ display: 'flex', gap: '16px' }}>
                        <span style={{ fontSize: '13px' }}><span style={{ color: '#71717a' }}>Peso </span><b>{fmt(r.weight, ' kg')}</b></span>
                        <span style={{ fontSize: '13px' }}><span style={{ color: '#71717a' }}>Grasso </span><b>{fmt(r.fat_mass, '%')}</b></span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- WORKOUT SESSION (timer + serie) ----------
function WorkoutSession({ workout, previousSessions, onSave, onCancel }) {
  const lastSession = previousSessions[previousSessions.length - 1];
  const [logs, setLogs] = useState(() =>
    (workout.exercises || []).map((ex, i) => {
      const setsCount = Math.max(1, parseInt(ex.sets) || 3);
      const prevEx = lastSession?.exerciseLogs?.[i];
      return {
        name: ex.name,
        targetReps: ex.reps,
        targetRest: ex.rest,
        sets: Array.from({ length: setsCount }, (_, j) => ({
          weight: prevEx?.sets?.[j]?.weight || '',
          reps: prevEx?.sets?.[j]?.reps || '',
          done: false,
        })),
      };
    })
  );
  const [startedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [running, setRunning] = useState(true);
  const [pausedAt, setPausedAt] = useState(null);
  const [pausedTotal, setPausedTotal] = useState(0);
  const [restTimer, setRestTimer] = useState(null);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (!restTimer) return;
    const t = setInterval(() => {
      const left = restTimer.duration - Math.floor((Date.now() - restTimer.startAt) / 1000);
      if (left <= 0) {
        if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain); gain.connect(ctx.destination);
            osc.frequency.value = 880; gain.gain.value = 0.3;
            osc.start(); osc.stop(ctx.currentTime + 0.25);
          }
        } catch (e) {}
        setRestTimer(null);
      } else {
        setNow(Date.now());
      }
    }, 500);
    return () => clearInterval(t);
  }, [restTimer]);

  const parseRest = (str) => {
    if (!str) return 60;
    const s = String(str).trim().toLowerCase();
    if (s.includes(':')) { const [m, sec] = s.split(':').map(x => parseInt(x) || 0); return m * 60 + sec; }
    return parseInt(s.replace(/[^0-9]/g, '')) || 60;
  };

  const elapsedSec = Math.floor(((running ? now : pausedAt) - startedAt - pausedTotal) / 1000);
  const restLeft = restTimer ? Math.max(0, restTimer.duration - Math.floor((Date.now() - restTimer.startAt) / 1000)) : 0;

  const togglePause = () => {
    if (running) { setPausedAt(Date.now()); setRunning(false); }
    else { setPausedTotal(p => p + (Date.now() - pausedAt)); setRunning(true); }
  };

  const updateSet = (exIdx, setIdx, patch) => {
    setLogs(L => L.map((ex, i) => i !== exIdx ? ex : { ...ex, sets: ex.sets.map((s, j) => j !== setIdx ? s : { ...s, ...patch }) }));
    if (patch.done === true) {
      const ex = logs[exIdx];
      setRestTimer({ duration: parseRest(ex?.targetRest), startAt: Date.now(), exName: ex.name });
    }
  };
  const addSet = (exIdx) => setLogs(L => L.map((ex, i) => i !== exIdx ? ex : { ...ex, sets: [...ex.sets, { weight: ex.sets[ex.sets.length - 1]?.weight || '', reps: '', done: false }] }));
  const removeSet = (exIdx, setIdx) => setLogs(L => L.map((ex, i) => i !== exIdx ? ex : { ...ex, sets: ex.sets.filter((_, j) => j !== setIdx) }));

  const totalSets = logs.reduce((a, e) => a + e.sets.length, 0);
  const doneSets = logs.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);

  const finish = () => {
    if (doneSets === 0 && !window.confirm('Nessuna serie completata. Salvare comunque?')) return;
    onSave({ id: uid(), date: new Date(startedAt).toISOString(), durationSec: elapsedSec, exerciseLogs: logs });
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', zIndex: 60, overflowY: 'auto', paddingBottom: '80px' }}>
      {/* Sticky timer */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, background: '#09090b', borderBottom: '1px solid #27272a', padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a' }}>Durata</div>
            <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '38px', lineHeight: 1, color: '#ef4444', fontVariantNumeric: 'tabular-nums' }}>{formatDuration(elapsedSec)}</div>
          </div>
          <button onClick={togglePause} style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #3f3f46', background: 'none', color: 'white', fontSize: '14px', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            {running ? '⏸ Pausa' : '▶ Riprendi'}
          </button>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a' }}>Serie</div>
            <div style={{ fontSize: '24px', fontWeight: 'bold', fontVariantNumeric: 'tabular-nums' }}><span style={{ color: '#ef4444' }}>{doneSets}</span>/{totalSets}</div>
          </div>
        </div>
        <div style={{ marginTop: '8px', height: '4px', background: '#27272a', borderRadius: '9999px', overflow: 'hidden' }}>
          <div style={{ height: '100%', background: '#ef4444', transition: 'width 0.3s', width: `${totalSets ? (doneSets / totalSets * 100) : 0}%` }} />
        </div>
      </div>

      <div style={{ padding: '16px' }}>
        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '4px' }}>in allenamento</div>
        <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '32px', lineHeight: 1, margin: '0 0 16px' }}>{workout.name}</h1>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {logs.map((ex, exIdx) => {
            const allDone = ex.sets.length > 0 && ex.sets.every(s => s.done);
            return (
              <div key={exIdx} style={{ background: '#18181b', border: `1px solid ${allDone ? 'rgba(239,68,68,0.4)' : '#27272a'}`, borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '12px' }}>#{exIdx + 1}</span>
                  <span style={{ fontWeight: 'bold', flex: 1 }}>{ex.name}</span>
                  {allDone && <span style={{ fontSize: '10px', textTransform: 'uppercase', color: '#ef4444', fontWeight: 'bold' }}>✓ Fatto</span>}
                </div>
                <div style={{ fontSize: '12px', color: '#71717a', marginBottom: '10px' }}>
                  Obiettivo: {ex.targetReps || '–'} rip. · Recupero {ex.targetRest || '–'}
                </div>
                {/* Header colonne */}
                <div style={{ display: 'grid', gridTemplateColumns: '28px 1fr 1fr 44px 28px', gap: '6px', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', padding: '0 4px', marginBottom: '4px' }}>
                  <div>set</div><div>kg</div><div>rip.</div><div></div><div></div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {ex.sets.map((set, setIdx) => (
                    <div key={setIdx} style={{ display: 'grid', gridTemplateColumns: '28px 1fr 1fr 44px 28px', gap: '6px', alignItems: 'center', padding: '6px', borderRadius: '8px', background: set.done ? 'rgba(239,68,68,0.1)' : 'transparent' }}>
                      <div style={{ textAlign: 'center', fontSize: '12px', fontWeight: 'bold', color: '#71717a' }}>{setIdx + 1}</div>
                      <input type="number" inputMode="decimal" value={set.weight} onChange={e => updateSet(exIdx, setIdx, { weight: e.target.value })} placeholder="0"
                        style={{ width: '100%', background: '#27272a', border: 'none', borderRadius: '6px', padding: '8px', color: 'white', fontSize: '14px', fontWeight: '600', textAlign: 'center', outline: 'none' }} />
                      <input type="number" inputMode="numeric" value={set.reps} onChange={e => updateSet(exIdx, setIdx, { reps: e.target.value })} placeholder="0"
                        style={{ width: '100%', background: '#27272a', border: 'none', borderRadius: '6px', padding: '8px', color: 'white', fontSize: '14px', fontWeight: '600', textAlign: 'center', outline: 'none' }} />
                      <button onClick={() => updateSet(exIdx, setIdx, { done: !set.done })}
                        style={{ height: '36px', borderRadius: '6px', border: 'none', fontWeight: 'bold', fontSize: '14px', cursor: 'pointer', background: set.done ? '#ef4444' : '#27272a', color: set.done ? 'white' : '#71717a' }}>
                        {set.done ? '✓' : '○'}
                      </button>
                      <button onClick={() => removeSet(exIdx, setIdx)} style={{ background: 'none', border: 'none', color: '#52525b', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                  <button onClick={() => addSet(exIdx)} style={{ width: '100%', padding: '8px', borderRadius: '8px', border: '1px dashed #3f3f46', background: 'none', color: '#71717a', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}>
                    <Plus size={12} /> Aggiungi serie
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Rest timer overlay */}
      {restTimer && (
        <div style={{ position: 'fixed', bottom: '80px', left: 0, right: 0, zIndex: 70, padding: '0 16px', pointerEvents: 'none' }}>
          <div style={{ background: 'linear-gradient(135deg, #dc2626, #ef4444)', borderRadius: '16px', padding: '12px 16px', boxShadow: '0 8px 32px rgba(239,68,68,0.4)', display: 'flex', alignItems: 'center', gap: '12px', pointerEvents: 'auto' }}>
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <svg width="48" height="48" viewBox="0 0 48 48" style={{ transform: 'rotate(-90deg)' }}>
                <circle cx="24" cy="24" r="20" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="4" />
                <circle cx="24" cy="24" r="20" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 20}
                  strokeDashoffset={2 * Math.PI * 20 * (1 - restLeft / restTimer.duration)}
                  style={{ transition: 'stroke-dashoffset 0.5s linear' }} />
              </svg>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 'bold', fontSize: '14px' }}>{restLeft}</div>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'rgba(255,255,255,0.7)', fontWeight: 'bold' }}>Recupero</div>
              <div style={{ color: 'white', fontWeight: 'bold', fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{restTimer.exName}</div>
            </div>
            <button onClick={() => setRestTimer(r => ({ ...r, duration: r.duration + 15 }))} style={{ padding: '6px 10px', borderRadius: '6px', background: 'rgba(255,255,255,0.2)', border: 'none', color: 'white', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>+15s</button>
            <button onClick={() => setRestTimer(null)} style={{ padding: '6px', borderRadius: '6px', background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', cursor: 'pointer', display: 'flex' }}><X size={16} /></button>
          </div>
        </div>
      )}

      {/* Bottom action bar */}
      <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 65, background: 'rgba(9,9,11,0.95)', backdropFilter: 'blur(16px)', borderTop: '1px solid #27272a', padding: '12px 16px' }}>
        <div style={{ display: 'flex', gap: '8px', maxWidth: '600px', margin: '0 auto' }}>
          <button onClick={onCancel} style={{ flex: 1, padding: '14px', borderRadius: '12px', border: '1px solid #27272a', background: 'none', color: 'white', fontWeight: '600', fontSize: '14px', cursor: 'pointer' }}>Annulla</button>
          <button onClick={finish} style={{ flex: 2, padding: '14px', borderRadius: '12px', border: 'none', background: '#ef4444', color: 'white', fontWeight: 'bold', fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', boxShadow: '0 4px 16px rgba(239,68,68,0.3)' }}>
            <Save size={16} /> Termina e salva
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- I MIEI ALLENAMENTI ----------
function AthleteWorkouts({ athleteId, onClose }) {
  const [loading, setLoading] = useState(true);
  const [workouts, setWorkouts] = useState([]);
  const [sessions, setSessions] = useState({}); // { workoutId: [session, ...] }
  const [activeWorkout, setActiveWorkout] = useState(null); // workout in corso

  useEffect(() => {
    const load = async () => {
      if (!athleteId) { setLoading(false); return; }
      const { data: wrows, error: we } = await supabase
        .from('workouts')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('created_at', { ascending: false });
      if (we) console.error('Errore caricamento schede:', we);

      const { data: srows, error: se } = await supabase
        .from('workout_sessions')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('date', { ascending: true });
      if (se) console.error('Errore caricamento sessioni:', se);

      const grouped = {};
      (srows || []).forEach(s => {
        const wid = s.workout_id;
        if (!grouped[wid]) grouped[wid] = [];
        grouped[wid].push({ id: s.id, date: s.date, durationSec: (s.duration_minutes || 0) * 60, exerciseLogs: s.exercises_data || [] });
      });

      setWorkouts((wrows || []).map(row => ({
        id: row.id,
        name: row.name,
        description: row.description || '',
        exercises: row.exercises || [],
        createdAt: row.created_at,
      })));
      setSessions(grouped);
      setLoading(false);
    };
    load();
  }, [athleteId]);

  const saveSession = async (workoutId, session) => {
    // Salva su Supabase
    try {
      const { error } = await supabase.from('workout_sessions').insert({
        athlete_id: athleteId,
        workout_id: workoutId,
        date: session.date ? session.date.slice(0, 10) : new Date().toISOString().slice(0, 10),
        duration_minutes: session.durationSec ? Math.round(session.durationSec / 60) : null,
        exercises_data: session.exerciseLogs || [],
      });
      if (error) console.error('Errore salvataggio sessione:', error);
    } catch (err) {
      console.error('Errore salvataggio sessione:', err);
    }
    // Aggiorna stato locale
    setSessions(prev => {
      const list = prev[workoutId] || [];
      return { ...prev, [workoutId]: [...list, session] };
    });
    setActiveWorkout(null);
  };

  // Se c'è un allenamento attivo, mostra WorkoutSession a tutto schermo
  if (activeWorkout) {
    return (
      <WorkoutSession
        workout={activeWorkout}
        previousSessions={sessions[activeWorkout.id] || []}
        onSave={(s) => saveSession(activeWorkout.id, s)}
        onCancel={() => setActiveWorkout(null)}
      />
    );
  }

  const fmtDate = (d) => { if (!d) return ''; try { return new Date(d).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' }); } catch { return d; } };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', zIndex: 50, overflowY: 'auto', paddingBottom: '60px' }}>
      <div style={{ padding: '20px' }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '16px', padding: 0 }}>← Indietro</button>
        <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '40px', lineHeight: 1, margin: '0 0 4px' }}>I MIEI ALLENAMENTI</h1>
        <p style={{ fontSize: '12px', color: '#71717a', margin: '0 0 24px' }}>Le tue schede personalizzate</p>

        {loading && <div style={{ textAlign: 'center', padding: '40px', color: '#71717a', fontSize: '13px' }}>Caricamento…</div>}

        {!loading && workouts.length === 0 && (
          <div style={{ textAlign: 'center', padding: '48px 20px', border: '1px dashed #27272a', borderRadius: '16px' }}>
            <div style={{ fontSize: '36px', marginBottom: '12px' }}>💪</div>
            <div style={{ fontSize: '14px', color: '#a1a1aa' }}>Nessuna scheda ancora</div>
            <div style={{ fontSize: '12px', color: '#52525b', marginTop: '4px' }}>Il tuo coach creerà le tue schede di allenamento</div>
          </div>
        )}

        {!loading && workouts.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {workouts.map((w) => {
              const wSessions = sessions[w.id] || [];
              const lastSession = wSessions[wSessions.length - 1];
              return (
                <div key={w.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px' }}>
                  {/* Header scheda */}
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '22px', lineHeight: 1, marginBottom: '4px' }}>{w.name}</div>
                    {w.description && <div style={{ fontSize: '12px', color: '#a1a1aa' }}>{w.description}</div>}
                  </div>

                  {/* Info esercizi + sessioni */}
                  <div style={{ display: 'flex', gap: '16px', marginBottom: '14px' }}>
                    <div style={{ fontSize: '12px', color: '#71717a' }}>
                      <span style={{ color: '#d4d4d8', fontWeight: 'bold' }}>{w.exercises?.length || 0}</span> esercizi
                    </div>
                    <div style={{ fontSize: '12px', color: '#71717a' }}>
                      <span style={{ color: '#d4d4d8', fontWeight: 'bold' }}>{wSessions.length}</span> sessioni
                    </div>
                    {lastSession && (
                      <div style={{ fontSize: '12px', color: '#71717a' }}>
                        Ultima: <span style={{ color: '#d4d4d8' }}>{fmtDate(lastSession.date)}</span>
                      </div>
                    )}
                  </div>

                  {/* Lista esercizi (preview) */}
                  {w.exercises && w.exercises.length > 0 && (
                    <div style={{ background: '#09090b', borderRadius: '10px', padding: '10px 12px', marginBottom: '14px' }}>
                      {w.exercises.slice(0, 4).map((ex, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: i < Math.min(w.exercises.length, 4) - 1 ? '1px solid #27272a' : 'none' }}>
                          <span style={{ fontSize: '13px', color: '#d4d4d8' }}>{ex.name}</span>
                          <span style={{ fontSize: '12px', color: '#71717a' }}>{ex.sets}×{ex.reps}</span>
                        </div>
                      ))}
                      {w.exercises.length > 4 && (
                        <div style={{ fontSize: '11px', color: '#52525b', paddingTop: '6px', textAlign: 'center' }}>+{w.exercises.length - 4} altri esercizi</div>
                      )}
                    </div>
                  )}

                  {/* Bottone inizia */}
                  <button
                    onClick={() => setActiveWorkout(w)}
                    style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: 'linear-gradient(135deg, #ef4444, #dc2626)', color: 'white', fontWeight: 'bold', fontSize: '15px', cursor: 'pointer', letterSpacing: '0.05em', boxShadow: '0 4px 16px rgba(239,68,68,0.25)' }}
                  >
                    ▶ INIZIA ALLENAMENTO
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- MAIN ATHLETE VIEW ----------
export default function AthleteView() {
  const { profile, session } = useContext(UserContext);
  const [openSection, setOpenSection] = useState(null);

  const firstName = profile?.name || 'Atleta';
  const surname = profile?.surname || '';
  const email = session?.user?.email || '';
  const athleteId = session?.user?.id;

  const sections = [
    { icon: '💪', title: 'I MIEI ALLENAMENTI', description: 'Le tue schede personalizzate', color: '#ef4444', coming: false, key: 'workouts' },
    { icon: '🍎', title: 'LA MIA DIETA', description: 'Conta calorie e macro', color: '#10b981', coming: false, key: 'diet' },
    { icon: '📊', title: 'I MIEI PROGRESSI', description: 'Misurazioni e foto', color: '#3b82f6', coming: false, key: 'progress' },
    { icon: '❤️', title: 'CHECK-IN', description: 'Come stai oggi?', color: '#f59e0b', coming: true },
    { icon: '💬', title: 'MESSAGGI COACH', description: 'Scrivi al tuo coach', color: '#8b5cf6', coming: true },
  ];

  return (
    <div style={{ minHeight: '100vh', background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', paddingBottom: '100px' }}>
      {openSection === 'workouts' && (
        <AthleteWorkouts athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'diet' && (
        <DietTracker userId={session?.user?.id} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'progress' && (
        <ProgressView athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}

      <div style={{ padding: '24px 20px 16px', background: 'linear-gradient(180deg, rgba(239,68,68,0.15) 0%, transparent 100%)', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.25em', color: '#ef4444', fontWeight: 'bold', marginBottom: '4px' }}>Preparatore</div>
            <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '22px', lineHeight: 0.9, letterSpacing: '0.04em' }}>ALESSANDRO GIANELLA</div>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'linear-gradient(135deg, #ef4444, #b91c1c)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '18px', boxShadow: '0 4px 12px rgba(239,68,68,0.3)' }}>
            {firstName.charAt(0).toUpperCase()}
          </div>
        </div>
        <div style={{ marginTop: '24px' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a1a1aa', marginBottom: '6px' }}>CIAO</div>
          <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '52px', lineHeight: 0.9, letterSpacing: '0.02em', margin: 0, background: 'linear-gradient(180deg, #ffffff 0%, #a1a1aa 100%)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
            {firstName.toUpperCase()}<br />{surname.toUpperCase()}
          </h1>
        </div>
      </div>

      <div style={{ padding: '24px 20px' }}>
        <div style={{ background: 'linear-gradient(135deg, rgba(239,68,68,0.15) 0%, rgba(239,68,68,0.05) 100%)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '16px', padding: '20px', marginBottom: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ fontSize: '32px', lineHeight: 1 }}>🐻</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>Benvenuto in PalestraApp!</div>
              <div style={{ fontSize: '12px', color: '#d4d4d8', lineHeight: 1.5 }}>Sei collegato come atleta del coach Alessandro. Le funzionalità sono in fase di attivazione.</div>
            </div>
          </div>
        </div>

        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>AREA PERSONALE</div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {sections.map((s, i) => (
            <div key={i} onClick={() => { if (!s.coming && s.key) setOpenSection(s.key); }}
              style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px', display: 'flex', alignItems: 'center', gap: '14px', opacity: s.coming ? 0.7 : 1, cursor: s.coming ? 'default' : 'pointer', position: 'relative', transition: 'all 0.2s' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: s.color + '20', border: '1px solid ' + s.color + '40', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px', flexShrink: 0 }}>{s.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '13px', fontWeight: 'bold', letterSpacing: '0.05em', marginBottom: '2px' }}>{s.title}</div>
                <div style={{ fontSize: '11px', color: '#a1a1aa' }}>{s.description}</div>
              </div>
              {s.coming ? (
                <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', background: '#27272a', padding: '4px 8px', borderRadius: '6px', fontWeight: 'bold', whiteSpace: 'nowrap' }}>IN ARRIVO</div>
              ) : (
                <div style={{ fontSize: '20px', color: '#52525b' }}>›</div>
              )}
            </div>
          ))}
        </div>

        <div style={{ marginTop: '32px' }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>ACCOUNT</div>
          <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0' }}>
              <span style={{ fontSize: '11px', color: '#a1a1aa', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Nome</span>
              <span style={{ fontSize: '13px', fontWeight: 'bold' }}>{firstName} {surname}</span>
            </div>
            <div style={{ height: '1px', background: '#27272a', margin: '8px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0' }}>
              <span style={{ fontSize: '11px', color: '#a1a1aa', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Email</span>
              <span style={{ fontSize: '13px', wordBreak: 'break-all', textAlign: 'right' }}>{email}</span>
            </div>
            <div style={{ height: '1px', background: '#27272a', margin: '8px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0' }}>
              <span style={{ fontSize: '11px', color: '#a1a1aa', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Ruolo</span>
              <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#ef4444' }}>ATLETA</span>
            </div>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: '32px', fontSize: '10px', color: '#52525b', letterSpacing: '0.1em' }}>PALESTRAAPP · v1.0</div>
      </div>
    </div>
  );
}
