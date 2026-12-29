import React, { useContext, useState, useEffect, useMemo, useRef, Suspense, lazy } from 'react';
import { UserContext } from './AuthGate.jsx';
import { supabase } from './supabase.js';
import { X, Plus, Save } from 'lucide-react';
import { computeRecoveryScore, computeDeloadPercent, SUPPLEMENT_DISCLAIMER, SUPPLEMENT_GOALS, supplementGoalLabel, TIMING_SLOTS, timingSlotLabel } from './coachAdvisor.js';
import {
  SUPPLEMENT_CATEGORIES, DOSAGE_UNITS, WEEKDAYS, ALL_WEEKDAY_IDS,
  categoryLabel, categoryIcon, searchCatalog, sortCatalog, groupByCategory, daysOfWeekSummary,
} from './supplementCatalog.js';

const DietTracker = lazy(() => import('./DietTracker.jsx'));
const AthleteAdvisorView = lazy(() => import('./AthleteAdvisorView.jsx'));

// ---------- HELPERS ----------
function uid() { 
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
// Abbina il log di un esercizio di una sessione precedente cercando prima per nome + occorrenza
// (n-esima volta che quel nome compare nella scheda corrente, non la posizione assoluta): stabile
// anche se il coach ha riordinato/inserito/rimosso esercizi diversi, ma distingue comunque due
// esercizi con lo STESSO nome nella stessa scheda (es. un blocco duplicato con "Panca piana"
// pesante e "Panca piana" leggera) invece di abbinarli entrambi al primo log trovato con quel nome.
// Solo se non trovato ripiega sulla posizione grezza.
function findLoggedExercise(exerciseLogs, name, idx, occurrence = 0) {
  if (!exerciseLogs) return undefined;
  if (name) {
    const matches = exerciseLogs.filter(e => e?.name === name);
    if (matches.length > 0) return matches[Math.min(occurrence, matches.length - 1)];
  }
  return exerciseLogs[idx];
}

function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------- WORKOUT BLOCKS (stessa logica di App.jsx, duplicata per questo bundle separato) ----------
function toExerciseEntry(ex) {
  return {
    id: ex.id || uid(),
    name: ex.name || '',
    libRef: ex.libRef || '',
    sets: ex.sets || '',
    reps: ex.reps || '',
    weight: ex.weight || '',
    rest: ex.rest || '',
    rpe: ex.rpe || '',
    rir: ex.rir || '',
    tempo: ex.tempo || '',
    velocity: ex.velocity || '',
    toFailure: !!ex.toFailure,
    notes: ex.notes || '',
    videoUrl: ex.videoUrl || '',
    image: ex.image || '',
    muscle: ex.muscle || '',
    musclesSecondary: ex.musclesSecondary || [],
    intensityTechniques: ex.intensityTechniques || [],
    categoria: ex.categoria || 'multiarticolare',
    dropset: ex.dropset || null,
    restPause: ex.restPause || null,
    cluster: ex.cluster || null,
    holdTime: ex.holdTime || '',
  };
}

function normalizeToBlocks(exercises) {
  const list = exercises || [];
  if (list.length === 0) return [];
  const first = list[0];
  if (first && typeof first === 'object' && 'mode' in first && Array.isArray(first.exercises)) {
    return list;
  }
  const blocks = [];
  const consumed = new Set();
  list.forEach((ex, i) => {
    if (consumed.has(i)) return;
    if (ex.supersetGroup) {
      const partnerIdx = list.findIndex((e, j) => j !== i && e.supersetGroup === ex.supersetGroup);
      if (partnerIdx !== -1) {
        const partner = list[partnerIdx];
        consumed.add(i);
        consumed.add(partnerIdx);
        const ordered = ex.supersetPair && !partner.supersetPair ? [partner, ex] : [ex, partner];
        // Prefissi distinti ("sg-" vs "single-"): un supersetGroup e l'indice grezzo di un altro
        // esercizio possono coincidere numericamente, producendo altrimenti due blocchi con lo
        // stesso id (key duplicate/possibile scambio di stato tra i due nel rendering).
        blocks.push({ id: `legacy-sg-${ex.supersetGroup}`, mode: 'superset', config: {}, exercises: ordered.map(toExerciseEntry) });
        return;
      }
      // supersetGroup orfano (nessun partner trovato): tratto come esercizio singolo classico.
    }
    blocks.push({ id: `legacy-single-${i}`, mode: 'classic', config: {}, exercises: [toExerciseEntry(ex)] });
  });
  return blocks;
}

const WORKOUT_MODE_LABELS = {
  classic: 'Serie e Ripetizioni', tempo: 'A Tempo', tabata: 'Tabata', emom: 'EMOM',
  amrap: 'AMRAP', fortime: 'For Time', circuit: 'Circuito', superset: 'Superset',
  triset: 'Triset', giant: 'Giant Set', dropset: 'Dropset', restpause: 'Rest Pause',
  cluster: 'Cluster Set', pyramid: 'Piramidale', ladder: 'Ladder', isometric: 'Isometria', free: 'Allenamento Libero',
};

function describeBlockConfig(block) {
  const c = block.config || {};
  switch (block.mode) {
    case 'tempo': return `${c.workSec || '?'}″ lavoro / ${c.restSec || '?'}″ recupero${c.rounds ? ` × ${c.rounds} giri` : ''}`;
    case 'tabata': return `${c.workSec ?? 20}″/${c.restSec ?? 10}″ × ${c.rounds || 8} round × ${c.series || 1} serie`;
    case 'emom': return `${c.totalMinutes || '?'} min · ${c.repsPerMinute || '?'} rip/min`;
    case 'amrap': return `${c.durationSec ? Math.round(c.durationSec / 60) : '?'} min, giri illimitati`;
    case 'fortime': return `${c.target ? c.target + ' · ' : ''}${c.rounds ? c.rounds + ' round' : ''}`.trim() || 'Nel minor tempo possibile';
    case 'circuit': return `${c.rounds || '?'} giri · rec. esercizi ${c.restBetweenExercises || 0}s · rec. giri ${c.restBetweenRounds || 0}s`;
    case 'superset': case 'triset': case 'giant': return `Recupero finale ${c.finalRest || 0}s`;
    case 'pyramid': return c.style === 'desc' ? 'Decrescente' : c.style === 'double' ? 'Doppia piramide' : 'Crescente';
    case 'ladder': return `${c.start || '?'} → ${c.end || '?'} (passo ${c.step || 1})`;
    default: return '';
  }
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

  // Seconda linea: massa grassa (%), solo se ci sono almeno 2 valori validi
  const fatData = data.filter(r => r.fat_mass !== null && r.fat_mass !== undefined && r.fat_mass !== '');
  const hasFatLine = fatData.length >= 2;
  let fatLinePath = null, fatPoints = [];
  if (hasFatLine) {
    const fats = data.map(r => (r.fat_mass !== null && r.fat_mass !== undefined && r.fat_mass !== '') ? Number(r.fat_mass) : null);
    const validFats = fats.filter(v => v !== null);
    const fMin = Math.min(...validFats), fMax = Math.max(...validFats), fRange = fMax - fMin || 1;
    fatPoints = data.map((r, i) => {
      if (fats[i] === null) return null;
      return {
        x: pad + (i / (data.length - 1)) * (w - 2 * pad),
        y: pad + (1 - (fats[i] - fMin) / fRange) * (h - 2 * pad),
      };
    }).filter(p => p !== null);
    fatLinePath = fatPoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  }

  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px', marginBottom: '16px' }}>
      <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>ANDAMENTO PESO {hasFatLine ? '/ GRASSO' : ''}</div>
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
        {hasFatLine && <path d={fatLinePath} fill="none" stroke="#f4f4f5" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray="4 3" />}
        {hasFatLine && fatPoints.map((p, i) => <circle key={`f${i}`} cx={p.x} cy={p.y} r="3" fill="#f4f4f5" />)}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', fontSize: '11px', color: '#71717a' }}>
        <span>{weights[0]} kg</span><span>{weights[weights.length - 1]} kg</span>
      </div>
      {hasFatLine && (
        <div style={{ display: 'flex', gap: '16px', marginTop: '10px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#a1a1aa' }}>
            <span style={{ width: '14px', height: '2px', background: '#ef4444', display: 'inline-block', borderRadius: '2px' }} /> Peso (kg)
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#a1a1aa' }}>
            <span style={{ width: '14px', height: '2px', background: '#f4f4f5', display: 'inline-block', borderRadius: '2px' }} /> Massa grassa (%)
          </span>
        </div>
      )}
      <div style={{ fontSize: '11px', color: '#52525b', fontStyle: 'italic', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #27272a', lineHeight: 1.5 }}>
        Se la linea del peso resta stabile mentre quella del grasso scende, l'atleta sta facendo recomposition: perde grasso e guadagna muscolo.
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
      try {
        const { data, error } = await supabase.from('measurements').select('*').eq('athlete_id', athleteId).order('date', { ascending: false });
        if (error) console.error('Errore caricamento misurazioni:', error);
        setRows(data || []);
      } catch (err) {
        console.error('Errore caricamento misurazioni:', err);
      } finally {
        setLoading(false);
      }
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
        {(() => {
          if (!latest) return null;
          const giorni = Math.floor((Date.now() - new Date(latest.date || latest.created_at).getTime()) / (1000 * 60 * 60 * 24));
          if (giorni < 10) return null;
          return (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '12px 14px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '16px' }}>📏</span>
              <div style={{ fontSize: '12px', color: '#a1a1aa' }}>Non aggiorni le tue misure da {giorni} giorni. Aggiornale per seguire meglio i tuoi progressi.</div>
            </div>
          );
        })()}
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
              <div style={{ marginBottom: '24px' }}>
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
        <SupplementsSection athleteId={athleteId} />
      </div>
    </div>
  );
}

// ---------- INTEGRAZIONE ----------
// Sezione di sola raccolta dati (il cliente dichiara cosa assume): l'analisi vera e propria vive
// nella schermata Coach AI (AthleteAdvisorView.jsx), che legge questi stessi dati — mai una
// sezione "Integrazione" separata e scollegata dal resto del Coach AI, per esplicita richiesta.
// Disponibile anche a clienti senza scheda di allenamento o piano alimentare: non dipende da
// nessuno dei due. SUPPLEMENT_GOALS/supplementGoalLabel vivono in coachAdvisor.js: è lì che il
// campo "obiettivo" viene anche usato per giudicare la coerenza dei consigli, unica fonte di verità
// per evitare che id/etichette divergano tra form e motore.

function SupplementForm({ initial, catalogItem, onSave, onCancel, saving }) {
  const [name, setName] = useState(initial?.name || catalogItem?.name || '');
  const [brand, setBrand] = useState(initial?.brand || '');
  const [dosage, setDosage] = useState(initial?.dosage || '');
  // Nessun default silenzioso a 'g'/1: una riga esistente senza unità/frequenza dichiarate (es. una
  // vecchia voce a testo libero come "3g") non deve mai vedersi assegnare un'unità o una frequenza
  // che il cliente non ha scelto — altrimenti al salvataggio si scriverebbe un dato fabbricato
  // (es. "3g" + unità "g" salvata a parte -> "3g g" mostrato ovunque).
  const [dosageUnit, setDosageUnit] = useState(initial?.dosage_unit || '');
  const [dailyIntakes, setDailyIntakes] = useState(initial?.daily_intakes != null ? String(initial.daily_intakes) : '');
  const [timingSlots, setTimingSlots] = useState(initial?.timing_slots || []);
  const [preciseTimeInput, setPreciseTimeInput] = useState('');
  const [daysOfWeek, setDaysOfWeek] = useState(initial?.days_of_week?.length > 0 ? initial.days_of_week : ALL_WEEKDAY_IDS);
  const [goal, setGoal] = useState(initial?.goal || '');
  const [sideEffects, setSideEffects] = useState(initial?.side_effects || '');
  const [notes, setNotes] = useState(initial?.notes || '');

  const inputStyle = { width: '100%', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '10px', padding: '10px 12px', color: 'white', fontSize: '13px', outline: 'none', boxSizing: 'border-box', marginBottom: '10px', fontFamily: 'inherit' };
  const canSave = name.trim().length > 0 && !saving;

  const toggleSlot = (id) => setTimingSlots(prev => prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]);
  const addPreciseTime = () => {
    if (!preciseTimeInput || timingSlots.includes(preciseTimeInput)) return;
    setTimingSlots(prev => [...prev, preciseTimeInput]);
    setPreciseTimeInput('');
  };
  const removeTiming = (v) => setTimingSlots(prev => prev.filter(s => s !== v));
  // Almeno un giorno resta sempre selezionato: senza questo vincolo, deselezionare tutti e 7 i
  // giorni produrrebbe lo stesso array vuoto [] usato per convenzione per "tutti i giorni" — un
  // cliente che intende "nessun giorno" (per errore o per sospendere l'assunzione) si ritroverebbe
  // invece "tutti i giorni" al successivo caricamento, l'esatto opposto di quanto lasciato sullo schermo.
  const toggleDay = (id) => setDaysOfWeek(prev => {
    if (prev.includes(id)) return prev.length > 1 ? prev.filter(d => d !== id) : prev;
    return [...prev, id];
  });

  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px', marginBottom: '14px' }}>
      {catalogItem && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', padding: '8px 10px', background: '#09090b', border: '1px solid #27272a', borderRadius: '10px' }}>
          <span style={{ fontSize: '18px' }}>{categoryIcon(catalogItem.category)}</span>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700 }}>{catalogItem.name}</div>
            <div style={{ fontSize: '10px', color: '#71717a' }}>{categoryLabel(catalogItem.category)}</div>
          </div>
        </div>
      )}
      {!catalogItem && (
        <input style={inputStyle} placeholder="Integratore (es. Creatina monoidrato)*" value={name} onChange={e => setName(e.target.value)} />
      )}
      <input style={inputStyle} placeholder="Marca (facoltativo)" value={brand} onChange={e => setBrand(e.target.value)} />

      <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
        <input style={{ ...inputStyle, marginBottom: 0, flex: 1 }} placeholder="Dosaggio (es. 5)" value={dosage} onChange={e => setDosage(e.target.value)} />
        <select style={{ ...inputStyle, marginBottom: 0, width: '110px', flex: 'none' }} value={dosageUnit} onChange={e => setDosageUnit(e.target.value)}>
          <option value="">Unità</option>
          {DOSAGE_UNITS.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
      </div>

      <div style={{ marginBottom: '10px' }}>
        <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '6px' }}>Assunzioni al giorno (facoltativo)</div>
        <input type="number" min="1" max="10" placeholder="—" style={{ ...inputStyle, marginBottom: 0, width: '80px' }} value={dailyIntakes}
          onChange={e => {
            const raw = e.target.value;
            if (raw === '') { setDailyIntakes(''); return; }
            setDailyIntakes(String(Math.max(1, Math.min(10, Number(raw) || 1))));
          }} />
      </div>

      <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '6px' }}>Orario/i di assunzione (facoltativo, puoi sceglierne più di uno)</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
        {TIMING_SLOTS.map(slot => (
          <button key={slot.id} type="button" onClick={() => toggleSlot(slot.id)}
            style={{ padding: '6px 10px', borderRadius: '8px', border: timingSlots.includes(slot.id) ? '1px solid #ef4444' : '1px solid #3f3f46', background: timingSlots.includes(slot.id) ? 'rgba(239,68,68,0.15)' : 'transparent', color: timingSlots.includes(slot.id) ? '#ef4444' : '#a1a1aa', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}>
            {slot.label}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
        <input type="time" value={preciseTimeInput} onChange={e => setPreciseTimeInput(e.target.value)}
          style={{ ...inputStyle, marginBottom: 0, flex: 1 }} />
        <button type="button" onClick={addPreciseTime} disabled={!preciseTimeInput}
          style={{ padding: '0 16px', borderRadius: '10px', border: '1px solid #3f3f46', background: 'transparent', color: preciseTimeInput ? '#ef4444' : '#52525b', fontWeight: 700, fontSize: '13px', cursor: preciseTimeInput ? 'pointer' : 'default' }}>
          + Aggiungi
        </button>
      </div>
      {timingSlots.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
          {timingSlots.map(v => (
            <div key={v} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '5px 8px', borderRadius: '8px', background: '#09090b', border: '1px solid #27272a', fontSize: '11px', color: '#d4d4d8' }}>
              {timingSlotLabel(v)}
              <button type="button" onClick={() => removeTiming(v)} style={{ background: 'none', border: 'none', color: '#71717a', cursor: 'pointer', padding: 0, fontSize: '13px', lineHeight: 1 }}>×</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '6px' }}>Giorni della settimana</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
        {WEEKDAYS.map(d => (
          <button key={d.id} type="button" onClick={() => toggleDay(d.id)}
            style={{ width: '38px', padding: '6px 0', borderRadius: '8px', border: daysOfWeek.includes(d.id) ? '1px solid #ef4444' : '1px solid #3f3f46', background: daysOfWeek.includes(d.id) ? 'rgba(239,68,68,0.15)' : 'transparent', color: daysOfWeek.includes(d.id) ? '#ef4444' : '#a1a1aa', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}>
            {d.label}
          </button>
        ))}
      </div>

      <select style={inputStyle} value={goal} onChange={e => setGoal(e.target.value)}>
        <option value="">Obiettivo principale (facoltativo)</option>
        {SUPPLEMENT_GOALS.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}
      </select>
      <textarea style={{ ...inputStyle, resize: 'none' }} rows={2} placeholder="Effetti indesiderati percepiti (facoltativo)" value={sideEffects} onChange={e => setSideEffects(e.target.value)} />
      <textarea style={{ ...inputStyle, resize: 'none', marginBottom: '14px' }} rows={2} placeholder="Note personali (facoltativo)" value={notes} onChange={e => setNotes(e.target.value)} />
      <div style={{ display: 'flex', gap: '8px' }}>
        <button onClick={onCancel} disabled={saving} style={{ flex: 1, padding: '12px', borderRadius: '10px', border: '1px solid #3f3f46', background: 'transparent', color: '#a1a1aa', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}>Annulla</button>
        <button
          onClick={() => onSave({
            name: name.trim(), brand: brand.trim() || null, dosage: dosage.trim() || null,
            dosage_unit: (dosage.trim() && dosageUnit) ? dosageUnit : null,
            daily_intakes: dailyIntakes === '' ? null : Number(dailyIntakes),
            timing_slots: timingSlots, days_of_week: daysOfWeek.length === 7 ? [] : daysOfWeek,
            goal: goal || null, catalog_id: catalogItem?.id || initial?.catalog_id || null,
            side_effects: sideEffects.trim() || null, notes: notes.trim() || null,
          })}
          disabled={!canSave}
          style={{ flex: 2, padding: '12px', borderRadius: '10px', border: 'none', background: '#ef4444', color: 'white', fontWeight: 'bold', fontSize: '13px', cursor: canSave ? 'pointer' : 'default', opacity: canSave ? 1 : 0.5 }}>
          {saving ? 'Salvataggio...' : 'Salva'}
        </button>
      </div>
    </div>
  );
}

const FAVORITES_STORAGE_PREFIX = 'palestraapp:supplement-favorites:';
function loadFavoriteIds(athleteId) {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_PREFIX + athleteId);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}
function persistFavoriteIds(athleteId, set) {
  try { localStorage.setItem(FAVORITES_STORAGE_PREFIX + athleteId, JSON.stringify([...set])); } catch {}
}

const CATALOG_SORT_OPTIONS = [
  { id: 'categoria', label: 'Per categoria' },
  { id: 'alfabetico', label: 'Alfabetico' },
  { id: 'popolari', label: 'Più utilizzati' },
  { id: 'preferiti', label: 'Preferiti' },
];

function CatalogRow({ item, isFavorite, onToggleFavorite, onAdd }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '12px' }}>
      <span style={{ fontSize: '22px', flexShrink: 0 }}>{categoryIcon(item.category)}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '13px', fontWeight: 700 }}>{item.name}</div>
        <div style={{ fontSize: '10px', color: '#71717a', marginBottom: '4px' }}>{categoryLabel(item.category)}</div>
        <div style={{ fontSize: '11px', color: '#a1a1aa', lineHeight: 1.4 }}>{item.description}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <button onClick={onToggleFavorite} style={{ background: 'none', border: 'none', color: isFavorite ? '#f59e0b' : '#3f3f46', fontSize: '18px', cursor: 'pointer', padding: 0, lineHeight: 1 }}>
          {isFavorite ? '★' : '☆'}
        </button>
        <button onClick={onAdd} style={{ background: '#ef4444', color: 'white', border: 'none', borderRadius: '8px', padding: '6px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>+ Aggiungi</button>
      </div>
    </div>
  );
}

function SupplementCatalogBrowser({ favorites, onToggleFavorite, onPick, onManual, onClose }) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sortBy, setSortBy] = useState('categoria');

  const filtered = useMemo(() => {
    let list = searchCatalog(query);
    if (categoryFilter) list = list.filter(i => i.category === categoryFilter);
    return sortCatalog(list, sortBy, favorites);
  }, [query, categoryFilter, sortBy, favorites]);

  const grouped = sortBy === 'categoria' ? groupByCategory(filtered) : null;

  const inputStyle = { width: '100%', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '10px', padding: '10px 12px', color: 'white', fontSize: '13px', outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit' };

  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px', marginBottom: '14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <div style={{ fontSize: '13px', fontWeight: 700 }}>Catalogo integratori</div>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#71717a', fontSize: '12px', cursor: 'pointer', padding: 0 }}>Chiudi</button>
      </div>

      <input style={{ ...inputStyle, marginBottom: '8px' }} placeholder="🔍 Cerca un integratore..." value={query} onChange={e => setQuery(e.target.value)} />
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
        <select style={{ ...inputStyle, flex: 1 }} value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
          <option value="">Tutte le categorie</option>
          {SUPPLEMENT_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
        </select>
        <select style={{ ...inputStyle, flex: 1 }} value={sortBy} onChange={e => setSortBy(e.target.value)}>
          {CATALOG_SORT_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '20px', color: '#52525b', fontSize: '12px', fontStyle: 'italic' }}>Nessun risultato per "{query}"</div>
      ) : grouped ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {grouped.map(([catId, catItems]) => (
            <div key={catId}>
              <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', fontWeight: 'bold', marginBottom: '8px' }}>
                {categoryIcon(catId)} {categoryLabel(catId)}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {catItems.map(item => (
                  <CatalogRow key={item.id} item={item} isFavorite={favorites.has(item.id)} onToggleFavorite={() => onToggleFavorite(item.id)} onAdd={() => onPick(item)} />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {filtered.map(item => (
            <CatalogRow key={item.id} item={item} isFavorite={favorites.has(item.id)} onToggleFavorite={() => onToggleFavorite(item.id)} onAdd={() => onPick(item)} />
          ))}
        </div>
      )}

      <button onClick={onManual} style={{ width: '100%', marginTop: '14px', padding: '11px', borderRadius: '10px', border: '1px dashed #3f3f46', background: 'transparent', color: '#a1a1aa', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
        Non lo trovi? Aggiungi manualmente
      </button>
    </div>
  );
}

function SupplementsSection({ athleteId }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('list'); // 'list' | 'catalog' | 'form'
  const [editingId, setEditingId] = useState(null);
  const [pendingCatalogItem, setPendingCatalogItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [deletingId, setDeletingId] = useState(null);
  const deletingRef = useRef(false);
  const [favorites, setFavorites] = useState(() => loadFavoriteIds(athleteId));

  const load = async () => {
    if (!athleteId) { setLoading(false); return; }
    try {
      const { data, error } = await supabase.from('supplements').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false });
      if (error) console.error('Errore caricamento integratori:', error);
      setItems(data || []);
    } catch (err) {
      console.error('Errore caricamento integratori:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [athleteId]);

  const toggleFavorite = (catalogId) => {
    setFavorites(prev => {
      const next = new Set(prev);
      if (next.has(catalogId)) next.delete(catalogId); else next.add(catalogId);
      persistFavoriteIds(athleteId, next);
      return next;
    });
  };

  const openCatalog = () => setMode('catalog');
  const pickCatalogItem = (item) => { setPendingCatalogItem(item); setMode('form'); };
  const pickManual = () => { setPendingCatalogItem(null); setMode('form'); };
  const startEdit = (it) => { setEditingId(it.id); setPendingCatalogItem(null); setMode('form'); };
  const cancelForm = () => { setMode('list'); setEditingId(null); setPendingCatalogItem(null); };

  // Guardia sincrona anti-doppio-invio: savingRef (non lo state, che è asincrono) blocca un
  // secondo tap prima ancora del primo re-render, stesso pattern già usato altrove nell'app.
  const handleSave = async (values) => {
    if (savingRef.current) return;
    savingRef.current = true; setSaving(true);
    try {
      const { error } = editingId
        ? await supabase.from('supplements').update({ ...values, updated_at: new Date().toISOString() }).eq('id', editingId)
        : await supabase.from('supplements').insert({ athlete_id: athleteId, ...values });
      if (error) {
        console.error('Errore salvataggio integratore:', error);
        alert('Salvataggio non riuscito, riprova.');
        return;
      }
      setMode('list'); setEditingId(null); setPendingCatalogItem(null);
      await load();
    } finally {
      savingRef.current = false; setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (deletingRef.current) return;
    if (!confirm('Eliminare questo integratore?')) return;
    deletingRef.current = true; setDeletingId(id);
    try {
      const { error } = await supabase.from('supplements').delete().eq('id', id);
      if (error) {
        console.error('Errore eliminazione integratore:', error);
        alert('Eliminazione non riuscita, riprova.');
        return;
      }
      await load();
    } catch (err) {
      console.error('Errore eliminazione integratore:', err);
      alert('Eliminazione non riuscita, riprova.');
    } finally {
      deletingRef.current = false; setDeletingId(null);
    }
  };

  const editingItem = editingId ? items.find(i => i.id === editingId) : null;

  return (
    <div style={{ marginTop: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', fontWeight: 'bold' }}>🧪 Integrazione</div>
        {mode === 'list' && (
          <button onClick={openCatalog} style={{ background: 'none', border: '1px solid #3f3f46', color: '#ef4444', borderRadius: '8px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>+ Aggiungi</button>
        )}
      </div>

      {mode === 'catalog' && (
        <SupplementCatalogBrowser favorites={favorites} onToggleFavorite={toggleFavorite} onPick={pickCatalogItem} onManual={pickManual} onClose={() => setMode('list')} />
      )}

      {mode === 'form' && (
        <SupplementForm initial={editingItem} catalogItem={pendingCatalogItem} onSave={handleSave} onCancel={cancelForm} saving={saving} />
      )}

      {mode === 'list' && (loading ? (
        <div style={{ textAlign: 'center', color: '#71717a', fontSize: '12px', padding: '16px' }}>Caricamento…</div>
      ) : items.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '24px 16px', border: '1px dashed #27272a', borderRadius: '14px', fontSize: '12px', color: '#52525b' }}>
          Nessun integratore inserito. Aggiungilo per ricevere consigli personalizzati dal Coach AI.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {items.map(it => (
            <div key={it.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '12px 14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>{it.name}{it.brand ? ` · ${it.brand}` : ''}</div>
                  <div style={{ fontSize: '11px', color: '#71717a', marginTop: '2px' }}>
                    {[
                      it.dosage ? `${it.dosage}${it.dosage_unit ? ' ' + it.dosage_unit : ''}` : null,
                      it.daily_intakes ? `${it.daily_intakes}x/giorno` : null,
                      (it.timing_slots && it.timing_slots.length > 0) ? it.timing_slots.map(timingSlotLabel).join(', ') : null,
                      it.goal ? supplementGoalLabel(it.goal) : null,
                    ].filter(Boolean).join(' · ') || 'Nessun dettaglio aggiuntivo'}
                  </div>
                  <div style={{ fontSize: '10px', color: '#52525b', marginTop: '2px' }}>{daysOfWeekSummary(it.days_of_week)}</div>
                  {it.side_effects && <div style={{ fontSize: '11px', color: '#f59e0b', marginTop: '4px' }}>⚠️ {it.side_effects}</div>}
                </div>
                <div style={{ display: 'flex', gap: '10px', flexShrink: 0, marginLeft: '10px' }}>
                  <button onClick={() => startEdit(it)} style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: '11px', cursor: 'pointer', padding: 0 }}>Modifica</button>
                  <button onClick={() => handleDelete(it.id)} disabled={!!deletingId} style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: '11px', cursor: deletingId ? 'default' : 'pointer', opacity: deletingId ? 0.5 : 1, padding: 0 }}>{deletingId === it.id ? 'Eliminazione...' : 'Elimina'}</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
      <div style={{ fontSize: '10px', color: '#52525b', marginTop: '12px', lineHeight: 1.5 }}>{SUPPLEMENT_DISCLAIMER}</div>
    </div>
  );
}

// ---------- CALCOLO SUGGERIMENTO CARICO ----------
// storicoRecente: array (dal più vecchio al più recente) di { done, completionRate } per le
// sessioni recenti in cui questo esercizio è stato effettivamente loggato — non solo un booleano,
// serve a calcolare sia la lunghezza reale dello stallo sia quanto si è mancato (computeDeloadPercent).
function calcolaSuggerimentoCarico({ prevExLog, categoria, storicoRecente, fase, recoveryScore }) {
  if (!prevExLog || !prevExLog.sets || prevExLog.sets.length === 0) return null;
  const pesoAttuale = Number(prevExLog.sets[0].weight) || 0;
  if (!pesoAttuale) return null;

  const tutteCompletate = prevExLog.sets.every(s => s.done);
  const stepPercent = categoria === 'isolamento' ? 0.02 : 0.03;
  const FASE_MOLT = { bulk: 1, mantenimento: 0.5, cut: 0 };
  const SOGLIA_PLATEAU = { bulk: 2, mantenimento: 2, cut: 3 };
  const soglia = SOGLIA_PLATEAU[fase] || 2;
  const storico = storicoRecente || [];
  const ultime = storico.slice(-soglia);
  const inPlateau = ultime.length === soglia && ultime.every(c => c.done === false);
  const arrotonda = (p) => { const step = p < 20 ? 0.5 : 1.25; return Math.round(p / step) * step; };

  if (inPlateau) {
    // Quante sedute consecutive (a ritroso da quella più recente) hanno fallito, anche oltre la
    // soglia minima che ha fatto scattare il controllo: uno stallo di 5 sedute è più serio di uno
    // appena rilevato a 2, e la profondità dello scarico (computeDeloadPercent) deve rifletterlo —
    // mai una percentuale fissa uguale per tutti gli stalli e tutti gli esercizi.
    let consecutiveFailedSessions = 0;
    for (let i = storico.length - 1; i >= 0; i--) {
      if (storico[i].done === false) consecutiveFailedSessions++;
      else break;
    }
    const falliteRecenti = storico.slice(storico.length - consecutiveFailedSessions);
    const avgCompletionRate = falliteRecenti.length > 0
      ? falliteRecenti.reduce((a, c) => a + c.completionRate, 0) / falliteRecenti.length
      : null;
    const percentuale = computeDeloadPercent({ consecutiveFailedSessions, avgCompletionRate, categoria, recoveryScore });
    const peso = arrotonda(pesoAttuale * (1 - percentuale / 100));
    return {
      tipo: 'deload', peso, pesoPrecedente: pesoAttuale, percentuale,
      messaggio: `${consecutiveFailedSessions} sedute di fila senza completare le serie: scarico calcolato in base a stallo, tipo di esercizio${recoveryScore != null ? ' e recupero recente' : ''}.`,
    };
  }
  if (!tutteCompletate) {
    return { tipo: 'ripeti', peso: pesoAttuale, messaggio: 'Non hai completato tutte le serie. Riprova con lo stesso carico.' };
  }
  if (fase === 'cut') {
    return { tipo: 'mantieni', peso: pesoAttuale, messaggio: "Sei in cut: l'obiettivo è mantenere il carico. Se ce la fai, punta a 1 rep in più." };
  }
  const moltiplicatoreFase = FASE_MOLT[fase] ?? 1;
  const incremento = pesoAttuale * stepPercent * moltiplicatoreFase;
  const peso = arrotonda(pesoAttuale + incremento);
  return {
    tipo: 'sali',
    peso,
    messaggio: fase === 'mantenimento' ? 'Sei in mantenimento: progressione più lenta.' : 'Tutte le serie completate. Pronto per il prossimo carico.',
  };
}
// ---------- TIMER LIVE (Fase 2): sequenza di fasi per modalità a tempo ----------
const TIMER_ELIGIBLE_MODES = new Set(['tempo', 'tabata', 'emom', 'amrap', 'fortime', 'circuit']);

function buildPhaseSequence(block) {
  const c = block?.config || {};
  const phases = [];
  const pushRest = (seconds, label) => {
    const s = Math.floor(Number(seconds)) || 0;
    if (s > 0) phases.push({ type: 'countdown', seconds: s, label, kind: 'rest' });
  };

  if (block?.mode === 'tempo') {
    const workSec = Math.max(1, parseInt(c.workSec) || 40);
    const restSec = Math.max(1, parseInt(c.restSec) || 20);
    // Limite di sicurezza: un valore anomalo (es. uno zero di troppo) non deve generare
    // migliaia di fasi e bloccare il timer live.
    const rounds = Math.min(100, parseInt(c.rounds) || 0);
    if (rounds > 0) {
      for (let r = 1; r <= rounds; r++) {
        phases.push({ type: 'countdown', seconds: workSec, label: `Lavoro · Giro ${r}/${rounds}`, kind: 'work' });
        phases.push({ type: 'countdown', seconds: restSec, label: `Recupero · Giro ${r}/${rounds}`, kind: 'rest' });
      }
    } else {
      phases.push({ type: 'countdown', seconds: workSec, label: 'Lavoro', kind: 'work' });
      phases.push({ type: 'countdown', seconds: restSec, label: 'Recupero', kind: 'rest', repeatable: true });
    }
    return phases;
  }

  if (block?.mode === 'tabata') {
    const workSec = Math.max(1, parseInt(c.workSec) || 20);
    const restSec = Math.max(1, parseInt(c.restSec) || 10);
    const rounds = Math.min(50, Math.max(1, parseInt(c.rounds) || 8));
    const series = Math.min(20, Math.max(1, parseInt(c.series) || 1));
    for (let s = 1; s <= series; s++) {
      for (let r = 1; r <= rounds; r++) {
        const suf = series > 1 ? `Serie ${s}/${series} · Round ${r}/${rounds}` : `Round ${r}/${rounds}`;
        phases.push({ type: 'countdown', seconds: workSec, label: `Lavoro · ${suf}`, kind: 'work' });
        phases.push({ type: 'countdown', seconds: restSec, label: `Recupero · ${suf}`, kind: 'rest' });
      }
    }
    return phases;
  }

  if (block?.mode === 'emom') {
    const total = Math.min(180, Math.max(1, parseInt(c.totalMinutes) || 10));
    for (let m = 1; m <= total; m++) {
      phases.push({ type: 'countdown', seconds: 60, label: `Minuto ${m}/${total}`, kind: 'work' });
    }
    return phases;
  }

  if (block?.mode === 'amrap') {
    phases.push({ type: 'countdown', seconds: Math.max(1, parseInt(c.durationSec) || 600), label: 'AMRAP · giri illimitati', kind: 'work' });
    return phases;
  }

  if (block?.mode === 'fortime') {
    phases.push({ type: 'countup', label: c.target ? `For Time · ${c.target}` : 'For Time', kind: 'work' });
    return phases;
  }

  if (block?.mode === 'circuit') {
    const exs = block.exercises || [];
    const rounds = Math.min(50, Math.max(1, parseInt(c.rounds) || 3));
    for (let r = 1; r <= rounds; r++) {
      exs.forEach((ex, i) => {
        phases.push({ type: 'manual', label: `${ex.name || 'Esercizio'} · Giro ${r}/${rounds}`, kind: 'work' });
        if (i === exs.length - 1) {
          if (r !== rounds) pushRest(c.restBetweenRounds, 'Recupero tra giri');
        } else {
          pushRest(c.restBetweenExercises, 'Recupero');
        }
      });
    }
    return phases;
  }

  return [];
}

function BlockTimer({ block }) {
  const phases = useMemo(() => buildPhaseSequence(block), [block]);
  const [status, setStatus] = useState('idle'); // idle | running | paused | done
  const [phaseIndex, setPhaseIndex] = useState(0);
  const [phaseStartAt, setPhaseStartAt] = useState(null);
  const [pausedAt, setPausedAt] = useState(null);
  const [pausedTotal, setPausedTotal] = useState(0);
  const [now, setNow] = useState(Date.now());
  const wakeLockRef = useRef(null);

  const playTone = (freq, dur = 0.25) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = freq; gain.gain.value = 0.3;
      osc.start(); osc.stop(ctx.currentTime + dur);
      // Senza chiudere il contesto, ogni transizione di fase (Tabata/EMOM possono averne decine)
      // ne accumula uno nuovo mai rilasciato: su sessioni lunghe, specie Safari/iOS, i suoni
      // possono smettere di funzionare a metà allenamento.
      setTimeout(() => ctx.close().catch(() => {}), (dur + 0.1) * 1000);
    } catch (e) {}
  };
  const cueEnter = (p) => {
    if (navigator.vibrate) navigator.vibrate(200);
    playTone(p.kind === 'rest' ? 440 : 880, 0.25);
  };
  const cueComplete = () => {
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
    playTone(660, 0.15);
    setTimeout(() => playTone(990, 0.15), 160);
  };

  const releaseWakeLock = () => {
    try { wakeLockRef.current?.release?.(); } catch (e) {}
    wakeLockRef.current = null;
  };
  useEffect(() => {
    let cancelled = false;
    const requestWakeLock = async () => {
      try {
        if (!('wakeLock' in navigator)) return;
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) { lock.release().catch(() => {}); return; }
        wakeLockRef.current = lock;
      } catch (e) {}
    };
    if (status === 'running') requestWakeLock(); else releaseWakeLock();
    return () => { cancelled = true; releaseWakeLock(); };
  }, [status]);

  useEffect(() => {
    if (status !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [status]);

  const advanceTo = (nextIndex, currentPhases) => {
    const seq = currentPhases || phases;
    if (nextIndex >= seq.length) { setStatus('done'); cueComplete(); return; }
    setPhaseIndex(nextIndex);
    setPhaseStartAt(Date.now());
    setPausedTotal(0);
    cueEnter(seq[nextIndex]);
  };

  useEffect(() => {
    if (status !== 'running' || !phases.length) return;
    const phase = phases[phaseIndex];
    if (phase.type !== 'countdown') return;
    const remaining = phase.seconds - Math.floor((now - phaseStartAt - pausedTotal) / 1000);
    if (remaining <= 0) {
      if (phase.repeatable) advanceTo(0);
      else advanceTo(phaseIndex + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, status]);

  if (!phases.length) return null;
  const phase = phases[phaseIndex];
  const elapsedSec = phaseStartAt ? Math.floor((now - phaseStartAt - pausedTotal) / 1000) : 0;
  const remaining = phase?.type === 'countdown' ? Math.max(0, phase.seconds - elapsedSec) : null;

  const start = () => {
    setPhaseIndex(0);
    setPhaseStartAt(Date.now());
    setPausedTotal(0);
    setNow(Date.now());
    setStatus('running');
    cueEnter(phases[0]);
  };
  const pause = () => { setPausedAt(Date.now()); setStatus('paused'); };
  const resume = () => { setPausedTotal(p => p + (Date.now() - pausedAt)); setStatus('running'); };
  const manualNext = () => advanceTo(phaseIndex + 1);
  const stopCountup = () => { setStatus('done'); cueComplete(); };

  return (
    <div style={{ background: '#09090b', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '12px', padding: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
        <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 'bold', color: '#ef4444' }}>{WORKOUT_MODE_LABELS[block.mode]}</span>
        {describeBlockConfig(block) && <span style={{ fontSize: '10px', color: '#71717a' }}>· {describeBlockConfig(block)}</span>}
      </div>

      {status === 'idle' && (
        <button onClick={start} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: '#ef4444', border: 'none', color: 'white', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer' }}>
          ▶ Avvia timer
        </button>
      )}

      {(status === 'running' || status === 'paused') && (
        <div>
          <div style={{ textAlign: 'center', marginBottom: '8px' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 'bold', marginBottom: '4px', color: phase.kind === 'rest' ? '#38bdf8' : '#ef4444' }}>{phase.label}</div>
            <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '44px', lineHeight: 1, color: 'white', fontVariantNumeric: 'tabular-nums' }}>
              {phase.type === 'countdown' ? formatDuration(remaining) : formatDuration(elapsedSec)}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={status === 'running' ? pause : resume} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: '1px solid #3f3f46', background: 'none', color: '#d4d4d8', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>
              {status === 'running' ? 'Pausa' : 'Riprendi'}
            </button>
            {phase.type === 'manual' && (
              <button onClick={manualNext} style={{ flex: 2, padding: '8px', borderRadius: '8px', background: '#ef4444', border: 'none', color: 'white', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>✓ Fatto — prossimo</button>
            )}
            {phase.type === 'countup' && (
              <button onClick={stopCountup} style={{ flex: 2, padding: '8px', borderRadius: '8px', background: '#ef4444', border: 'none', color: 'white', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer' }}>✓ Ho finito</button>
            )}
          </div>
        </div>
      )}

      {status === 'done' && (
        <div style={{ textAlign: 'center' }}>
          <div style={{ color: '#4ade80', fontSize: '14px', fontWeight: 'bold', marginBottom: '8px' }}>✓ Timer completato</div>
          <button onClick={start} style={{ width: '100%', padding: '8px', borderRadius: '8px', border: '1px solid #3f3f46', background: 'none', color: '#d4d4d8', fontSize: '12px', fontWeight: '600', cursor: 'pointer' }}>
            ↻ Ricomincia
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- WORKOUT SESSION (timer + serie) ----------
// Video dell'esecuzione del cliente per un singolo esercizio: mostra quello già caricato (se
// c'è) con un player, altrimenti il pulsante per caricarne uno. Il player vero e proprio
// recupera l'URL firmato solo quando serve (bucket privato, non pubblico) invece che per tutti
// gli esercizi al caricamento della schermata.
function ExerciseVideoBlock({ exerciseId, exerciseName, existingVideo, uploading, onUpload }) {
  const [signedUrl, setSignedUrl] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setSignedUrl(null);
    if (!existingVideo?.video_path) return;
    supabase.storage.from('exercise-videos').createSignedUrl(existingVideo.video_path, 3600).then(({ data, error }) => {
      if (cancelled) return;
      if (error) { console.error('Errore URL video esercizio:', error); return; }
      setSignedUrl(data?.signedUrl || null);
    });
    return () => { cancelled = true; };
  }, [existingVideo?.video_path]);

  const inputRef = useRef(null);
  const isUploading = uploading === exerciseId;

  return (
    <div style={{ background: '#09090b', border: '1px solid #27272a', borderRadius: '8px', padding: '8px 10px', marginBottom: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', fontWeight: 'bold' }}>Il tuo video</span>
        <button
          onClick={() => inputRef.current?.click()}
          disabled={isUploading}
          style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: '11px', fontWeight: 'bold', cursor: isUploading ? 'default' : 'pointer', opacity: isUploading ? 0.5 : 1, padding: 0 }}
        >
          {isUploading ? 'Caricamento...' : existingVideo ? 'Sostituisci' : '🎥 Carica video'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onUpload(exerciseId, exerciseName, file);
          }}
        />
      </div>
      {signedUrl && (
        <video controls preload="metadata" src={signedUrl} style={{ width: '100%', marginTop: '8px', borderRadius: '6px', maxHeight: '220px', background: '#000' }} />
      )}
    </div>
  );
}

function WorkoutSession({ workout, previousSessions, onSave, onCancel, recoveryScore = null }) {
  const lastSession = previousSessions[previousSessions.length - 1];
  const { profile } = useContext(UserContext);
  const fase = profile?.fase || 'bulk';
  // Flatten blocks (new format) into a linear exercise list, tagging each entry
  // with its originating block so the UI can show a mode header when the block
  // changes — the logging mechanics below stay exactly as before (Fase 1: no live timers).
  const blocks = useMemo(() => normalizeToBlocks(workout.exercises), [workout.exercises]);
  const flatExercises = useMemo(() => {
    const flat = [];
    const nameCounts = {};
    blocks.forEach(block => {
      (block.exercises || []).forEach((ex, idxInBlock) => {
        // _occurrence: quante volte questo nome è già comparso prima in questa scheda (0-based).
        // Serve a findLoggedExercise per distinguere due esercizi omonimi (blocco duplicato).
        const occurrence = nameCounts[ex.name] || 0;
        nameCounts[ex.name] = occurrence + 1;
        flat.push({ ...ex, _block: block, _blockIsFirst: idxInBlock === 0, _occurrence: occurrence });
      });
    });
    return flat;
  }, [blocks]);
  // Precalcolato una sola volta (previousSessions non cambia durante la sessione), invece che ad
  // ogni render dentro il map di logs più sotto: senza, ogni tap su un singolo peso/rip. rifaceva
  // questo giro su tutto lo storico per OGNI esercizio. Somma diretta invece di Math.max(0, ...arr):
  // uno storico molto lungo con lo spread può superare il limite di argomenti di una funzione.
  const recordStoricoByIdx = useMemo(() => {
    return flatExercises.map((ex, exIdx) => {
      let max = 0;
      previousSessions.forEach(s => {
        (findLoggedExercise(s.exerciseLogs, ex.name, exIdx, ex._occurrence)?.sets || []).forEach(x => {
          const w = Number(x.weight) || 0;
          if (w > max) max = w;
        });
      });
      return max;
    });
  }, [previousSessions, flatExercises]);
  const [logs, setLogs] = useState(() =>
    flatExercises.map((ex, i) => {
      const setsCount = Math.max(1, parseInt(ex.sets) || 3);
      const prevEx = findLoggedExercise(lastSession?.exerciseLogs, ex.name, i, ex._occurrence);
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
  // Ultimo video di esecuzione caricato dal cliente per ciascun esercizio di questa scheda,
  // indicizzato per exercise_id (id stabile assegnato dal coach nel builder): tiene solo
  // l'ultimo per id, le versioni precedenti restano in storage/DB ma non vengono mostrate qui.
  const [exerciseVideos, setExerciseVideos] = useState({});
  useEffect(() => {
    let cancelled = false;
    if (!workout?.id) return;
    supabase
      .from('exercise_videos')
      .select('id, exercise_id, video_path, created_at')
      .eq('workout_id', workout.id)
      .order('created_at', { ascending: true })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Errore caricamento video esercizi:', error); return; }
        const byExercise = {};
        (data || []).forEach(row => { byExercise[row.exercise_id] = row; });
        setExerciseVideos(byExercise);
      });
    return () => { cancelled = true; };
  }, [workout?.id]);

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
            setTimeout(() => ctx.close().catch(() => {}), 350);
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

  const [videoUploading, setVideoUploading] = useState(null); // exercise_id in caricamento, o null
  const uploadExerciseVideo = async (exerciseId, exerciseName, file) => {
    if (!file || !profile?.id || !workout?.id) return;
    setVideoUploading(exerciseId);
    try {
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
      const path = `${profile.id}/${workout.id}/${exerciseId}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('exercise-videos').upload(path, file, { upsert: true, contentType: file.type || 'video/mp4' });
      if (upErr) throw upErr;
      const { data: row, error: insErr } = await supabase.from('exercise_videos').insert({
        athlete_id: profile.id,
        coach_id: profile.coach_id,
        workout_id: workout.id,
        exercise_id: exerciseId,
        exercise_name: exerciseName,
        video_path: path,
      }).select('id, exercise_id, video_path, created_at').single();
      if (insErr) throw insErr;
      setExerciseVideos(v => ({ ...v, [exerciseId]: row }));
    } catch (e) {
      console.error('Errore caricamento video esercizio:', e);
      alert('Errore durante il caricamento del video, riprova.');
    } finally {
      setVideoUploading(null);
    }
  };

  const totalSets = logs.reduce((a, e) => a + e.sets.length, 0);
  const doneSets = logs.reduce((a, e) => a + e.sets.filter(s => s.done).length, 0);

  // Protezione da uscita accidentale (chiusura/refresh scheda, cambio app): senza questo, tutte
  // le serie segnate andrebbero perse senza alcun avviso, dato che i log vivono solo in memoria.
  const doneSetsRef = useRef(doneSets);
  useEffect(() => { doneSetsRef.current = doneSets; }, [doneSets]);
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (doneSetsRef.current > 0) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);
  // Protezione anche dal tasto/gesture "indietro": senza una voce di history dedicata, il primo
  // "indietro" durante un allenamento uscirebbe direttamente dall'app.
  // skipPopRef distingue un "indietro" reale dell'utente da quello programmatico che facciamo noi
  // per consumare questa stessa entry quando si esce con Salva/Annulla (pulsanti, non gesture):
  // senza, quella entry restava lì per sempre e il tasto indietro del browser doveva "assorbirla"
  // a vuoto una volta per ogni allenamento completato in quella sessione, prima di funzionare di nuovo.
  const skipPopRef = useRef(false);
  useEffect(() => {
    window.history.pushState({ workoutGuard: true }, '');
    const handlePopState = () => {
      if (skipPopRef.current) { skipPopRef.current = false; return; }
      if (doneSetsRef.current > 0) {
        if (window.confirm(`Uscire dall'allenamento? ${doneSetsRef.current} serie già segnate andranno perse.`)) {
          onCancel();
        } else {
          window.history.pushState({ workoutGuard: true }, '');
        }
      } else {
        onCancel();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- doneSets letto via ref per non ripushare stato ad ogni serie segnata
  }, []);

  const exitWorkout = (afterExit) => {
    skipPopRef.current = true;
    window.history.back();
    afterExit();
  };

 const [isSaving, setIsSaving] = useState(false);
  const finish = () => {
    if (isSaving) return;
    if (doneSets === 0 && !window.confirm('Nessuna serie completata. Salvare comunque?')) return;
    setIsSaving(true);
    exitWorkout(() => onSave({ id: uid(), date: new Date(startedAt).toISOString(), durationSec: elapsedSec, exerciseLogs: logs }));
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
        <div style={{ fontSize: '11px', color: '#71717a', lineHeight: 1.5, padding: '8px 0', borderTop: '1px solid #27272a', borderBottom: '1px solid #27272a', marginBottom: '16px', textAlign: 'center' }}>
          È un consiglio, non una regola: dipende da come ti senti oggi. Riposo e alimentazione contano quanto l'allenamento.
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {logs.map((ex, exIdx) => {
            const allDone = ex.sets.length > 0 && ex.sets.every(s => s.done);
            const meta = flatExercises[exIdx];
            const block = meta?._block;
            const showBlockHeader = block && meta._blockIsFirst && block.mode !== 'classic';
            return (
              <React.Fragment key={exIdx}>
              {showBlockHeader && TIMER_ELIGIBLE_MODES.has(block.mode) && (
                <BlockTimer key={block.id} block={block} />
              )}
              {showBlockHeader && !TIMER_ELIGIBLE_MODES.has(block.mode) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 2px' }}>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em', fontWeight: 'bold', color: '#ef4444' }}>{WORKOUT_MODE_LABELS[block.mode]}</span>
                  {describeBlockConfig(block) && <span style={{ fontSize: '10px', color: '#71717a' }}>· {describeBlockConfig(block)}</span>}
                </div>
              )}
              <div style={{ background: '#18181b', border: `1px solid ${allDone ? 'rgba(239,68,68,0.4)' : '#27272a'}`, borderRadius: '12px', padding: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '12px' }}>#{exIdx + 1}</span>
                  <span style={{ fontWeight: 'bold', flex: 1 }}>{ex.name}</span>
                  {allDone && <span style={{ fontSize: '10px', textTransform: 'uppercase', color: '#ef4444', fontWeight: 'bold' }}>✓ Fatto</span>}
                </div>
                
                <div style={{ fontSize: '12px', color: '#71717a', marginBottom: '10px' }}>
                  Obiettivo: {ex.targetReps || '–'} rip. · Recupero {ex.targetRest || '–'}
                </div>
                {flatExercises[exIdx]?.id && (
                  <ExerciseVideoBlock
                    exerciseId={flatExercises[exIdx].id}
                    exerciseName={ex.name}
                    existingVideo={exerciseVideos[flatExercises[exIdx].id]}
                    uploading={videoUploading}
                    onUpload={uploadExerciseVideo}
                  />
                )}
                {(() => {
                  const occurrence = flatExercises[exIdx]?._occurrence || 0;
                  const prevExLog = findLoggedExercise(lastSession?.exerciseLogs, ex.name, exIdx, occurrence);
                  if (!prevExLog) return null;
                  const categoria = flatExercises[exIdx]?.categoria || 'multiarticolare';
                  // Finestra più ampia di prima (8 invece di 3): non serve solo a rilevare lo stallo
                  // (soglia 2-3) ma anche a misurarne la lunghezza reale oltre quella soglia, per
                  // calcolare una percentuale di scarico proporzionata invece che fissa.
                  const storico = previousSessions.slice(-8).map(s => {
                    const e = findLoggedExercise(s.exerciseLogs, ex.name, exIdx, occurrence);
                    if (!e?.sets?.length) return null;
                    const totale = e.sets.length;
                    const fatte = e.sets.filter(x => x.done).length;
                    return { done: fatte === totale, completionRate: totale > 0 ? fatte / totale : 0 };
                  }).filter(v => v !== null);
                  const sugg = calcolaSuggerimentoCarico({ prevExLog, categoria, storicoRecente: storico, fase, recoveryScore });
                  if (!sugg) return null;
                  const colori = {
                    sali: { bg: 'rgba(34,197,94,0.12)', border: 'rgba(34,197,94,0.3)', text: '#4ade80' },
                    ripeti: { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.3)', text: '#fbbf24' },
                    mantieni: { bg: 'rgba(59,130,246,0.12)', border: 'rgba(59,130,246,0.3)', text: '#60a5fa' },
                    deload: { bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.3)', text: '#f87171' },
                  };
                  const c = colori[sugg.tipo];
                  const titolo = sugg.tipo === 'sali' ? `Oggi prova con ${sugg.peso}kg`
                    : sugg.tipo === 'ripeti' ? `Oggi resta su ${sugg.peso}kg`
                    : sugg.tipo === 'mantieni' ? `Oggi mantieni ${sugg.peso}kg`
                    : `Ultimo carico ${sugg.pesoPrecedente}kg → Carico consigliato ${sugg.peso}kg (-${sugg.percentuale}%)`;
                  return (
                    <div style={{ background: c.bg, border: `1px solid ${c.border}`, borderRadius: '8px', padding: '10px 12px', marginBottom: '10px' }}>
                      <div style={{ fontWeight: 'bold', fontSize: '13px', color: c.text }}>{titolo}</div>
                      <div style={{ fontSize: '11px', color: '#a1a1aa', marginTop: '3px', lineHeight: 1.4 }}>{sugg.messaggio}</div>
                    </div>
                  );
                
                })()}
                {(() => {
                  const recordStorico = recordStoricoByIdx[exIdx] || 0;
                  if (recordStorico === 0) return null;
                  const setPR = ex.sets.find(s => s.done && Number(s.weight) > recordStorico);
                  if (!setPR) return null;
                  return (
                    <div style={{ background: 'linear-gradient(135deg, rgba(251,191,36,0.15), rgba(251,191,36,0.05))', border: '1px solid rgba(251,191,36,0.35)', borderRadius: '8px', padding: '10px 12px', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '22px' }}>🏆</span>
                      <div>
                        <div style={{ fontWeight: 'bold', fontSize: '13px', color: '#fbbf24' }}>Nuovo record personale!</div>
                        <div style={{ fontSize: '11px', color: '#a1a1aa', marginTop: '2px' }}>{setPR.weight}kg — il tuo precedente massimo era {recordStorico}kg</div>
                      </div>
                    </div>
                  );
                })()}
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
              </React.Fragment>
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
          <button onClick={() => { if (doneSets === 0 || window.confirm(`Annullare l'allenamento? ${doneSets} serie già segnate andranno perse.`)) exitWorkout(onCancel); }} style={{ flex: 1, padding: '14px', borderRadius: '12px', border: '1px solid #27272a', background: 'none', color: 'white', fontWeight: '600', fontSize: '14px', cursor: 'pointer' }}>Annulla</button>
            <button onClick={finish} disabled={isSaving} style={{ flex: 2, padding: '14px', borderRadius: '12px', border: 'none', background: isSaving ? '#7f1d1d' : '#ef4444', color: 'white', fontWeight: 'bold', fontSize: '14px', cursor: isSaving ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', boxShadow: '0 4px 16px rgba(239,68,68,0.3)', opacity: isSaving ? 0.7 : 1 }}> 
            <Save size={16} /> {isSaving ? 'Salvataggio...' : 'Termina e salva'}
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
  const [recoveryScore, setRecoveryScore] = useState(null);

  useEffect(() => {
    const load = async () => {
      if (!athleteId) { setLoading(false); return; }
      try {
        // 3 query indipendenti (tabelle diverse, nessuna dipende dall'esito delle altre): in
        // parallelo invece che in sequenza. I check-in servono al Coach AI per pesare lo scarico
        // sul reale stato di recupero (computeDeloadPercent), non solo su stallo/tipo esercizio.
        const [{ data: wrows, error: we }, { data: srows, error: se }, { data: cirows, error: ce }] = await Promise.all([
          supabase.from('workouts').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false }),
          supabase.from('workout_sessions').select('*').eq('athlete_id', athleteId).order('date', { ascending: true }),
          supabase.from('check_ins').select('*').eq('athlete_id', athleteId).order('date', { ascending: false }).limit(30),
        ]);
        if (we) console.error('Errore caricamento schede:', we);
        if (se) console.error('Errore caricamento sessioni:', se);
        if (ce) console.error('Errore caricamento check-in:', ce);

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
          expiresAt: row.expires_at ? new Date(row.expires_at).getTime() : null,
        })));
        setSessions(grouped);
        setRecoveryScore(computeRecoveryScore(cirows || []));
      } catch (err) {
        console.error('Errore caricamento schede/sessioni:', err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [athleteId]);

  const saveSession = async (workoutId, session) => {
    // Salva su Supabase
    let saveError = null;
    try {
      const { error } = await supabase.from('workout_sessions').insert({
        athlete_id: athleteId,
        workout_id: workoutId,
        date: session.date ? session.date.slice(0, 10) : new Date().toISOString().slice(0, 10),
        duration_minutes: session.durationSec ? Math.round(session.durationSec / 60) : null,
        exercises_data: session.exerciseLogs || [],
      });
      saveError = error;
    } catch (err) {
      saveError = err;
    }
    if (saveError) {
      console.error('Errore salvataggio sessione:', saveError);
      alert('Attenzione: la sessione non è stata salvata sul server (controlla la connessione). Il coach potrebbe non vederla.');
    }
    // Aggiorna stato locale (anche in caso di errore, per non far perdere all'atleta il riepilogo appena fatto)
    setSessions(prev => {
      const list = prev[workoutId] || [];
      return { ...prev, [workoutId]: [...list, session] };
    });
    setActiveWorkout(null);
  };

  // Esercizi appiattiti per scheda (compatibile col vecchio formato piatto e col nuovo a blocchi)
  // Deve stare PRIMA del return anticipato qui sotto: un hook chiamato solo quando activeWorkout
  // è vuoto (e saltato quando l'atleta avvia un allenamento) rompe l'ordine degli hook di React
  // e fa crashare l'intero componente ("Rendered fewer hooks than expected", errore React #300) —
  // esattamente il crash segnalato da un cliente proprio nell'avviare un allenamento.
  const flatExercisesByWorkout = useMemo(() => {
    const map = {};
    workouts.forEach(w => { map[w.id] = normalizeToBlocks(w.exercises).flatMap(b => b.exercises || []); });
    return map;
  }, [workouts]);

  // Se c'è un allenamento attivo, mostra WorkoutSession a tutto schermo
  if (activeWorkout) {
    return (
      <WorkoutSession
        workout={activeWorkout}
        previousSessions={sessions[activeWorkout.id] || []}
        onSave={(s) => saveSession(activeWorkout.id, s)}
        onCancel={() => setActiveWorkout(null)}
        recoveryScore={recoveryScore}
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

        {(() => {
          const allDates = Object.values(sessions).flat().map(s => s.date).filter(Boolean);
          if (allDates.length === 0) return null;
          const weekKey = (d) => {
            const date = new Date(d);
            const day = (date.getUTCDay() + 6) % 7;
            const monday = new Date(date);
            monday.setUTCDate(date.getUTCDate() - day);
            return monday.toISOString().slice(0, 10);
          };
          const weeksSorted = Array.from(new Set(allDates.map(weekKey))).sort().reverse();
          let streak = 1;
          let cur = new Date(weeksSorted[0]);
          for (let i = 1; i < weeksSorted.length; i++) {
            const prevWeek = new Date(cur);
            prevWeek.setUTCDate(prevWeek.getUTCDate() - 7);
            if (prevWeek.toISOString().slice(0, 10) === weeksSorted[i]) { streak++; cur = prevWeek; } else break;
          }
          if (streak < 2) return null;
          return (
            <div style={{ background: 'linear-gradient(135deg, rgba(249,115,22,0.15), rgba(239,68,68,0.08))', border: '1px solid rgba(249,115,22,0.3)', borderRadius: '16px', padding: '16px', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '32px' }}>🔥</span>
              <div>
                <div style={{ fontWeight: 'bold', fontSize: '18px' }}>{streak} settimane di fila</div>
                <div style={{ fontSize: '12px', color: '#a1a1aa', marginTop: '2px' }}>Ti sei allenato ogni settimana, continua così</div>
              </div>
            </div>
          
      );
        })()}

        {(() => {
          const weekKey = (d) => {
            const date = new Date(d);
            const day = (date.getUTCDay() + 6) % 7;
            const monday = new Date(date);
            monday.setUTCDate(date.getUTCDate() - day);
            return monday.toISOString().slice(0, 10);
          };
          const thisWeekKey = weekKey(new Date());
          const sessioniSettimana = Object.values(sessions).flat().filter(s => s.date && weekKey(s.date) === thisWeekKey);
          if (sessioniSettimana.length === 0) return null;
          const kgTotali = sessioniSettimana.reduce((tot, s) => {
            return tot + (s.exerciseLogs || []).reduce((t2, ex) => {
              return t2 + (ex.sets || []).filter(set => set.done).reduce((t3, set) => t3 + (Number(set.weight) || 0) * (Number(set.reps) || 0), 0);
            }, 0);
          }, 0);
          return (
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px', marginBottom: '20px' }}>
              <div style={{ fontWeight: 'bold', fontSize: '14px', marginBottom: '12px' }}>La tua settimana</div>
              <div style={{ display: 'flex', gap: '16px' }}>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#4ade80' }}>{sessioniSettimana.length}</div>
                  <div style={{ fontSize: '10px', color: '#71717a' }}>sedute fatte</div>
                </div>
                <div>
                  <div style={{ fontSize: '20px', fontWeight: 'bold' }}>{kgTotali >= 1000 ? (kgTotali / 1000).toFixed(1) + 't' : Math.round(kgTotali) + 'kg'}</div>
                  <div style={{ fontSize: '10px', color: '#71717a' }}>kg totali spostati</div>
                </div>
              </div>
            </div>
          );
        })()}

  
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
              const wExercises = flatExercisesByWorkout[w.id] || [];
              return (
                <div key={w.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px' }}>
                 {/* Header scheda */}
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '22px', lineHeight: 1, marginBottom: '4px' }}>{w.name}</div>
                    {w.description && <div style={{ fontSize: '12px', color: '#a1a1aa' }}>{w.description}</div>}
                  </div>
                  {(() => {
                    if (!w.expiresAt) return null;
                    const giorni = Math.ceil((w.expiresAt - Date.now()) / (1000 * 60 * 60 * 24));
                    if (giorni > 7 || giorni < 0) return null;
                    return (
                      <div style={{ background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.3)', borderRadius: '8px', padding: '8px 12px', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '14px' }}>📅</span>
                        <div style={{ fontSize: '12px', color: '#93c5fd' }}>La tua scheda scade tra <strong>{giorni} {giorni === 1 ? 'giorno' : 'giorni'}</strong>. Contatta il coach per il rinnovo.</div>
                      </div>
                    );
                  })()}

                  {/* Info esercizi + sessioni */}
                  <div style={{ display: 'flex', gap: '16px', marginBottom: '14px' }}>
                    <div style={{ fontSize: '12px', color: '#71717a' }}>
                      <span style={{ color: '#d4d4d8', fontWeight: 'bold' }}>{wExercises.length}</span> esercizi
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
                  {wExercises.length > 0 && (
                    <div style={{ background: '#09090b', borderRadius: '10px', padding: '10px 12px', marginBottom: '14px' }}>
                      {wExercises.slice(0, 4).map((ex, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: i < Math.min(wExercises.length, 4) - 1 ? '1px solid #27272a' : 'none' }}>
                          <span style={{ fontSize: '13px', color: '#d4d4d8' }}>{ex.name}</span>
                          <span style={{ fontSize: '12px', color: '#71717a' }}>{ex.sets}×{ex.reps}</span>
                        </div>
                      ))}
                      {wExercises.length > 4 && (
                        <div style={{ fontSize: '11px', color: '#52525b', paddingTop: '6px', textAlign: 'center' }}>+{wExercises.length - 4} altri esercizi</div>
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

// ---------- MESSAGGI CON IL COACH ----------
function AthleteChat({ athleteId, onClose }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

  const loadMessages = async () => {
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('created_at', { ascending: true });
      if (error) console.error('Errore caricamento messaggi:', error);
      setMessages(data || []);
    } catch (err) {
      console.error('Errore caricamento messaggi:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!athleteId) { setLoading(false); return; }
    loadMessages();
    supabase.from('messages').update({ read: true })
      .eq('athlete_id', athleteId).eq('from_role', 'coach').eq('read', false)
      .then(() => {});

    const channel = supabase
      .channel(`realtime-athlete-messages-${athleteId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `athlete_id=eq.${athleteId}` }, loadMessages)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [athleteId]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft('');
    const { error } = await supabase.from('messages').insert({ athlete_id: athleteId, from_role: 'athlete', text, read: false });
    if (error) {
      console.error('Errore invio messaggio:', error);
      setDraft(text); // ripristina il testo: non è stato davvero inviato, l'utente non deve perderlo
      alert('Messaggio non inviato, riprova.');
    }
    setSending(false);
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', zIndex: 50, display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #27272a', display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
        <button onClick={onClose} style={{ background: '#27272a', border: 'none', color: 'white', width: '36px', height: '36px', borderRadius: '10px', fontSize: '18px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
        <div style={{ fontSize: '16px', fontWeight: 'bold' }}>💬 Messaggi con il coach</div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {loading ? (
          <div style={{ textAlign: 'center', color: '#71717a', fontSize: '13px', padding: '20px' }}>Caricamento...</div>
        ) : messages.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#71717a', fontSize: '13px', padding: '20px' }}>Nessun messaggio. Scrivi al tuo coach!</div>
        ) : (
          messages.map(m => (
            <div key={m.id} style={{ display: 'flex', justifyContent: m.from_role === 'athlete' ? 'flex-end' : 'flex-start' }}>
              <div style={{ maxWidth: '75%', borderRadius: '16px', padding: '8px 12px', background: m.from_role === 'athlete' ? '#ef4444' : '#27272a', color: 'white' }}>
                <div style={{ fontSize: '14px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</div>
                <div style={{ fontSize: '9px', marginTop: '4px', opacity: 0.7 }}>{new Date(m.created_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div style={{ padding: '12px 16px', borderTop: '1px solid #27272a', display: 'flex', gap: '8px', flexShrink: 0 }}>
        <textarea
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Scrivi un messaggio..."
          rows={1}
          style={{ flex: 1, background: '#27272a', border: 'none', borderRadius: '16px', padding: '10px 14px', color: 'white', fontSize: '14px', resize: 'none', outline: 'none', maxHeight: '100px' }}
        />
        <button
          onClick={send}
          disabled={!draft.trim() || sending}
          style={{ width: '40px', height: '40px', borderRadius: '50%', background: '#ef4444', border: 'none', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0, opacity: (!draft.trim() || sending) ? 0.5 : 1 }}
        >➤</button>
      </div>
    </div>
  );
}

// ---------- CHECK-IN SETTIMANALE ----------
const CHECKIN_MOODS = [
  { id: 'great', label: 'Ottimo', emoji: '😄' },
  { id: 'good', label: 'Bene', emoji: '🙂' },
  { id: 'neutral', label: 'Così così', emoji: '😐' },
  { id: 'bad', label: 'Male', emoji: '😞' },
];

function AthleteCheckIn({ athleteId, onClose }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mood, setMood] = useState(null);
  const [energy, setEnergy] = useState(7);
  const [soreness, setSoreness] = useState(7);
  const [sleep, setSleep] = useState(7);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('check_ins')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('date', { ascending: false })
        .limit(5);
      if (error) console.error('Errore caricamento check-in:', error);
      setHistory(data || []);
    } catch (err) {
      console.error('Errore caricamento check-in:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!athleteId) { setLoading(false); return; }
    load();
  }, [athleteId]);

  const weekKey = (d) => {
    const date = new Date(d);
    const day = (date.getUTCDay() + 6) % 7;
    const monday = new Date(date);
    monday.setUTCDate(date.getUTCDate() - day);
    return monday.toISOString().slice(0, 10);
  };
  const thisWeek = weekKey(new Date());
  const alreadyThisWeek = history.some(h => weekKey(h.date) === thisWeek);

  const submit = async () => {
    if (!mood || saving) return;
    setSaving(true);
    const { error } = await supabase.from('check_ins').insert({
      athlete_id: athleteId, date: new Date().toISOString(),
      mood, energy, soreness, sleep, notes: notes.trim() || null,
    });
    if (error) {
      console.error('Errore invio check-in:', error);
    } else {
      setSaved(true);
      setMood(null); setNotes(''); setEnergy(7); setSoreness(7); setSleep(7);
      load();
    }
    setSaving(false);
  };

  const slider = (label, value, setValue) => (
    <div style={{ marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
        <span style={{ fontSize: '12px', color: '#a1a1aa', fontWeight: 600 }}>{label}</span>
        <span style={{ fontSize: '13px', fontWeight: 'bold' }}>{value}/10</span>
      </div>
      <input type="range" min="1" max="10" value={value} onChange={e => setValue(Number(e.target.value))}
        style={{ width: '100%', accentColor: '#ef4444' }} />
    </div>
  );

  const moodLabel = { great: 'Ottimo', good: 'Bene', neutral: 'Così così', bad: 'Male' };
  const moodEmoji = { great: '😄', good: '🙂', neutral: '😐', bad: '😞' };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', zIndex: 50, overflowY: 'auto', paddingBottom: '40px' }}>
      <div style={{ padding: '20px' }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '16px', padding: 0 }}>← Indietro</button>
        <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '36px', lineHeight: 1, margin: '0 0 4px' }}>CHECK-IN</h1>
        <p style={{ fontSize: '12px', color: '#71717a', margin: '0 0 20px' }}>Come stai andando questa settimana?</p>

        {alreadyThisWeek && !saved && (
          <div style={{ background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: '12px', padding: '12px 14px', marginBottom: '16px', fontSize: '12px', color: '#86efac' }}>
            ✓ Hai già inviato un check-in questa settimana. Puoi comunque inviarne un altro se vuoi aggiornare il coach.
          </div>
        )}
        {saved && (
          <div style={{ background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: '12px', padding: '12px 14px', marginBottom: '16px', fontSize: '13px', color: '#86efac', fontWeight: 600 }}>
            ✓ Check-in inviato al tuo coach!
          </div>
        )}

        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '18px', marginBottom: '20px' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', fontWeight: 'bold', marginBottom: '10px' }}>Come ti senti?</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '18px' }}>
            {CHECKIN_MOODS.map(m => (
              <button key={m.id} onClick={() => setMood(m.id)}
                style={{ padding: '12px', borderRadius: '10px', border: mood === m.id ? '2px solid #ef4444' : '1px solid #27272a', background: mood === m.id ? 'rgba(239,68,68,0.1)' : '#09090b', color: 'white', cursor: 'pointer', fontSize: '13px', fontWeight: 600, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                <span style={{ fontSize: '22px' }}>{m.emoji}</span>{m.label}
              </button>
            ))}
          </div>

          {slider('Energia', energy, setEnergy)}
          {slider('Recupero / indolenzimento', soreness, setSoreness)}
          {slider('Qualità del sonno', sleep, setSleep)}

          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Note per il coach (opzionale)..."
            rows={3}
            style={{ width: '100%', background: '#27272a', border: '1px solid #3f3f46', borderRadius: '10px', padding: '10px 12px', color: 'white', fontSize: '13px', outline: 'none', boxSizing: 'border-box', resize: 'none', marginBottom: '14px', fontFamily: 'inherit' }}
          />

          <button onClick={submit} disabled={!mood || saving}
            style={{ width: '100%', padding: '14px', borderRadius: '12px', border: 'none', background: '#ef4444', color: 'white', fontWeight: 'bold', fontSize: '14px', cursor: (!mood || saving) ? 'default' : 'pointer', opacity: (!mood || saving) ? 0.5 : 1 }}>
            {saving ? 'Invio...' : 'Invia check-in'}
          </button>
        </div>

        <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', fontWeight: 'bold', marginBottom: '10px' }}>I tuoi ultimi check-in</div>
        {loading ? (
          <div style={{ textAlign: 'center', color: '#71717a', fontSize: '13px', padding: '20px' }}>Caricamento...</div>
        ) : history.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#71717a', fontSize: '13px', padding: '20px', border: '1px dashed #27272a', borderRadius: '12px' }}>Nessun check-in inviato ancora</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {history.map(h => (
              <div key={h.id} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '12px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontSize: '12px', color: '#a1a1aa' }}>{new Date(h.date).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })}</span>
                  <span style={{ fontSize: '13px', fontWeight: 600 }}>{moodEmoji[h.mood] || ''} {moodLabel[h.mood] || h.mood}</span>
                </div>
                <div style={{ fontSize: '11px', color: '#71717a' }}>Energia {h.energy}/10 · Recupero {h.soreness}/10 · Sonno {h.sleep}/10</div>
                {h.notes && <div style={{ fontSize: '12px', color: '#d4d4d8', fontStyle: 'italic', marginTop: '6px' }}>"{h.notes}"</div>}
              </div>
            ))}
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
  const [weekDone, setWeekDone] = useState(0);
  const [weekTarget, setWeekTarget] = useState(3);
  const [lastWeight, setLastWeight] = useState(null);
  const [lastFat, setLastFat] = useState(null);
  const [activeWorkoutName, setActiveWorkoutName] = useState(null);
  const [unreadMsgCount, setUnreadMsgCount] = useState(0);

  useEffect(() => {
    if (!athleteId) return;
    const loadUnread = async () => {
      try {
        const { count } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('athlete_id', athleteId).eq('from_role', 'coach').eq('read', false);
        setUnreadMsgCount(count || 0);
      } catch (err) {
        console.error('Errore conteggio messaggi non letti:', err);
      }
    };
    loadUnread();
    const channel = supabase
      .channel(`realtime-athlete-unread-${athleteId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `athlete_id=eq.${athleteId}` }, loadUnread)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [athleteId]);

  useEffect(() => {
    if (!athleteId) return;
    const loadStats = async () => {
      try {
        const now = new Date();
        const day = (now.getDay() + 6) % 7;
        const monday = new Date(now);
        monday.setHours(0, 0, 0, 0);
        monday.setDate(now.getDate() - day);
        const mondayStr = monday.toISOString().slice(0, 10);

        // 3 query indipendenti (tabelle diverse, nessuna dipende dall'esito delle altre): in
        // parallelo invece che in sequenza per non sommare 3 round-trip di rete all'apertura
        // della home, che ogni atleta vede al login.
        const [{ data: sess }, { data: wk }, { data: meas }] = await Promise.all([
          supabase.from('workout_sessions').select('date').eq('athlete_id', athleteId).gte('date', mondayStr),
          supabase.from('workouts').select('name, frequency').eq('athlete_id', athleteId).order('created_at', { ascending: false }).limit(1),
          supabase.from('measurements').select('weight, fat_mass').eq('athlete_id', athleteId).order('date', { ascending: false }).limit(1),
        ]);
        setWeekDone((sess || []).length);
        if (wk && wk[0]) {
          setWeekTarget(wk[0].frequency || 3);
          setActiveWorkoutName(wk[0].name);
        }
        if (meas && meas[0]) {
          setLastWeight(meas[0].weight);
          setLastFat(meas[0].fat_mass);
        }
      } catch (err) {
        console.error('Errore caricamento statistiche home:', err);
      }
    };
    loadStats();
  }, [athleteId]);

  const ringPct = weekTarget > 0 ? Math.min(100, Math.round((weekDone / weekTarget) * 100)) : 0;

const sections = [
    { svg: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="10" width="4" height="4" rx="1"/><rect x="19" y="10" width="4" height="4" rx="1"/><rect x="5" y="8" width="3" height="8" rx="1"/><rect x="16" y="8" width="3" height="8" rx="1"/><line x1="8" y1="12" x2="16" y2="12"/></svg>, title: 'I MIEI ALLENAMENTI', description: 'Le tue schede personalizzate', color: '#ef4444', coming: false, key: 'workouts' },
    { svg: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2" strokeLinecap="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>, title: 'LA MIA DIETA', description: 'Conta calorie e macro', color: '#22c55e', coming: false, key: 'diet' },
    { svg: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2" strokeLinecap="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>, title: 'I MIEI PROGRESSI', description: 'Misurazioni e foto', color: '#3b82f6', coming: false, key: 'progress' },
    { svg: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>, title: 'CHECK-IN', description: 'Come stai oggi?', color: '#f59e0b', coming: false, key: 'checkin' },
    { svg: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>, title: 'MESSAGGI COACH', description: 'Scrivi al tuo coach', color: '#8b5cf6', coming: false, key: 'messages' },
  ];
  
    return (
    <div style={{ minHeight: '100vh', background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', paddingBottom: '100px' }}>
      {openSection === 'workouts' && (
        <AthleteWorkouts athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'diet' && (
        <Suspense fallback={<div style={{ minHeight: '100vh', background: '#09090b', color: '#a1a1aa', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>Caricamento...</div>}>
          <DietTracker userId={session?.user?.id} coachId={profile?.coach_id} fase={profile?.fase} onClose={() => setOpenSection(null)} />
        </Suspense>
      )}
      {openSection === 'progress' && (
        <ProgressView athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'messages' && (
        <AthleteChat athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'checkin' && (
        <AthleteCheckIn athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'coachai' && (
        <Suspense fallback={<div style={{ minHeight: '100vh', background: '#09090b', color: '#a1a1aa', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>Caricamento...</div>}>
          <AthleteAdvisorView athleteId={athleteId} profile={profile} onClose={() => setOpenSection(null)} onOpenMessages={() => setOpenSection('messages')} />
        </Suspense>
      )}

      {/* HEADER con logo */}
      <div style={{ padding: '26px 20px 18px', textAlign: 'center', borderBottom: '1px solid #1c1c1e' }}>
        <img src="/logo.jpg" alt="A.G TRAINER" style={{ width: '72px', height: '72px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #ef4444', margin: '0 auto 12px', display: 'block' }} />
        <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '22px', letterSpacing: '0.12em', color: '#ef4444', lineHeight: 1 }}>A.G TRAINER</div>
        <div style={{ fontSize: '10px', color: '#71717a', letterSpacing: '0.2em', textTransform: 'uppercase', marginTop: '2px' }}>PERSONAL TRAINER</div>
      </div>

      <div style={{ padding: '16px 20px 0' }}>
        {/* HERO con anello settimanale */}
        <div style={{ background: 'linear-gradient(135deg, #1a0a0a, #0d0d0f)', border: '1px solid #27272a', borderRadius: '16px', padding: '18px', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ position: 'relative', width: '82px', height: '82px', flexShrink: 0 }}>
            <svg width="82" height="82" viewBox="0 0 82 82" style={{ transform: 'rotate(-90deg)' }}>
              <circle cx="41" cy="41" r="33" fill="none" stroke="#27272a" strokeWidth="7" />
              <circle cx="41" cy="41" r="33" fill="none" stroke="#22c55e" strokeWidth="7" strokeLinecap="round" strokeDasharray={2 * Math.PI * 33} strokeDashoffset={(2 * Math.PI * 33) * (1 - ringPct / 100)} style={{ transition: 'stroke-dashoffset 0.6s ease' }} />
            </svg>
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#fff', lineHeight: 1 }}>{weekDone}<span style={{ fontSize: '11px', color: '#71717a' }}>/{weekTarget}</span></div>
              <div style={{ fontSize: '7px', color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em', marginTop: '2px' }}>questa sett.</div>
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '10px', color: '#71717a', letterSpacing: '0.15em', textTransform: 'uppercase' }}>Bentornato</div>
            <div style={{ fontSize: '19px', fontWeight: 800, color: '#fff', margin: '1px 0 8px' }}>{firstName} {surname}</div>
            <div style={{ display: 'flex', gap: '14px' }}>
              {lastWeight != null && <span style={{ fontSize: '12px', color: '#a1a1aa' }}><b style={{ color: '#ef4444', fontWeight: 800 }}>{lastWeight}</b> kg</span>}
              {lastFat != null && <span style={{ fontSize: '12px', color: '#a1a1aa' }}><b style={{ color: '#fff', fontWeight: 800 }}>{lastFat}%</b> grasso</span>}
            </div>
          </div>
        </div>

        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#52525b', marginBottom: '10px', fontWeight: 'bold' }}>Area personale</div>

        {/* GRIGLIA stile A */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          {/* Allenamenti - full width */}
          <div onClick={() => setOpenSection('workouts')} style={{ gridColumn: '1 / 3', background: 'linear-gradient(135deg, rgba(239,68,68,0.18), rgba(239,68,68,0.04))', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '16px', padding: '16px', cursor: 'pointer' }}>
            <div style={{ marginBottom: '16px' }}>{sections[0].svg}</div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#fff' }}>Allenamenti</div>
            <div style={{ fontSize: '11px', color: '#d4d4d8', marginTop: '2px' }}>{activeWorkoutName ? activeWorkoutName : 'Le tue schede personalizzate'}</div>
          </div>
          {/* Dieta */}
          <div onClick={() => setOpenSection('diet')} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px', cursor: 'pointer' }}>
            <div style={{ marginBottom: '14px' }}>{sections[1].svg}</div>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#fff' }}>Dieta</div>
            <div style={{ fontSize: '11px', color: '#71717a', marginTop: '2px' }}>Calorie e macro</div>
          </div>
          {/* Progressi */}
          <div onClick={() => setOpenSection('progress')} style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '16px', cursor: 'pointer' }}>
            <div style={{ marginBottom: '14px' }}>{sections[2].svg}</div>
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#fff' }}>Progressi</div>
            <div style={{ fontSize: '11px', color: '#71717a', marginTop: '2px' }}>Misurazioni e foto</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
          <div onClick={() => setOpenSection('checkin')} style={{ flex: 1, background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '12px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            {sections[3].svg}<span style={{ fontSize: '11px', color: '#d4d4d8', fontWeight: 600 }}>Check-in</span>
          </div>
          <div onClick={() => setOpenSection('messages')} style={{ position: 'relative', flex: 1, background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '12px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
            {sections[4].svg}<span style={{ fontSize: '11px', color: '#d4d4d8', fontWeight: 600 }}>Messaggi</span>
            {unreadMsgCount > 0 && (
              <span style={{ position: 'absolute', top: '-6px', right: '-6px', width: '18px', height: '18px', borderRadius: '50%', background: '#ef4444', color: 'white', fontSize: '10px', fontWeight: 'bold', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{unreadMsgCount}</span>
            )}
          </div>
        </div>

        {/* Coach AI - full width, in evidenza */}
        <div onClick={() => setOpenSection('coachai')} style={{ marginTop: '10px', background: 'linear-gradient(135deg, rgba(139,92,246,0.18), rgba(139,92,246,0.04))', border: '1px solid rgba(139,92,246,0.3)', borderRadius: '16px', padding: '16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '12px' }}>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#fff' }}>Coach AI</div>
            <div style={{ fontSize: '11px', color: '#d4d4d8', marginTop: '2px' }}>Analisi automatica di dieta, allenamento e recupero</div>
          </div>
        </div>

        {/* Account */}
        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#52525b', margin: '18px 0 10px', fontWeight: 'bold' }}>Account</div>
        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', overflow: 'hidden' }}>
          <div style={{ padding: '13px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #27272a' }}>
            <span style={{ fontSize: '11px', color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Nome</span>
            <span style={{ fontSize: '13px', fontWeight: '600', color: '#fff' }}>{firstName} {surname}</span>
          </div>
          <div style={{ padding: '13px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #27272a' }}>
            <span style={{ fontSize: '11px', color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Email</span>
            <span style={{ fontSize: '12px', color: '#71717a', wordBreak: 'break-all', textAlign: 'right' }}>{email}</span>
          </div>
          <div style={{ padding: '13px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', color: '#71717a', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Ruolo</span>
            <span style={{ fontSize: '12px', fontWeight: '700', color: '#ef4444', letterSpacing: '0.1em' }}>ATLETA</span>
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: '24px', fontSize: '10px', color: '#52525b', letterSpacing: '0.1em' }}>PALESTRAAPP · v1.0</div>
      </div>
    </div>
  );
}
