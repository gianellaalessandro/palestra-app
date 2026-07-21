import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from './supabase.js';
import { runCoachAdvisor } from './coachAdvisor.js';

const WINDOW_DAYS = 28;
const FETCH_DAYS = 60; // finestra più ampia del calcolo: copre anche il periodo precedente per il trend

const STATUS_LABELS = { deficit: 'Deficit calorico', mantenimento: 'Normocalorica', surplus: 'Surplus calorico' };
const STATUS_COLORS = { deficit: '#38bdf8', mantenimento: '#22c55e', surplus: '#f59e0b' };
const FASE_LABELS = { bulk: 'Bulk', mantenimento: 'Mantenimento', cut: 'Cut' };
const LOAD_FLAG_LABELS = {
  carico_alto_intake_basso: 'Carico alto, intake basso',
  intake_alto_carico_basso: 'Intake alto, carico basso',
  bilanciato: 'Bilanciato',
};

// Vista di sola lettura per l'atleta, stesso motore di calcolo del tab "Coach AI" lato coach
// (src/coachAdvisor.js). L'atleta vede i propri numeri ma non può confermare l'obiettivo o
// modificare fase/livello di attività: restano dichiarazioni del coach, per design (vedi
// CoachAdvisorTab.jsx lato coach) — qui si mostra solo il gate, mai un controllo per bypassarlo.
export default function AthleteAdvisorView({ athleteId, profile, onClose, onOpenMessages }) {
  const [loading, setLoading] = useState(true);
  const [measurements, setMeasurements] = useState([]);
  const [foodLogRows, setFoodLogRows] = useState([]);
  const [workoutSessions, setWorkoutSessions] = useState([]);
  const [checkIns, setCheckIns] = useState([]);
  const [activeWorkout, setActiveWorkout] = useState(null);

  useEffect(() => {
    if (!athleteId) { setLoading(false); return; }
    let cancelled = false;
    const load = async () => {
      const since = new Date(Date.now() - FETCH_DAYS * 86400000).toISOString().slice(0, 10);
      const [{ data: meas }, { data: log }, { data: sess }, { data: ci }, { data: wk }] = await Promise.all([
        supabase.from('measurements').select('*').eq('athlete_id', athleteId).order('date', { ascending: false }),
        supabase.from('food_log').select('*').eq('user_id', athleteId).gte('log_date', since).order('log_date', { ascending: true }),
        supabase.from('workout_sessions').select('*').eq('athlete_id', athleteId).gte('date', since),
        supabase.from('check_ins').select('*').eq('athlete_id', athleteId).order('date', { ascending: false }).limit(30),
        supabase.from('workouts').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false }),
      ]);
      if (cancelled) return;
      setMeasurements(meas || []);
      setFoodLogRows(log || []);
      setWorkoutSessions(sess || []);
      setCheckIns(ci || []);
      const now = Date.now();
      const active = (wk || []).filter(w => !w.expires_at || new Date(w.expires_at).getTime() > now);
      // Stesso criterio di scelta di CoachAdvisorTab.jsx (ordina per updated_at/created_at più
      // recente): se esistessero più schede attive contemporaneamente, coach e atleta devono
      // vedere lo stesso "activeWorkout", non uno scelto in base a un ordine diverso.
      active.sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
      setActiveWorkout(active[0] || null);
      setLoading(false);
    };
    load();
    const channel = supabase
      .channel(`realtime-athlete-advisor-${athleteId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_log', filter: `user_id=eq.${athleteId}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'measurements', filter: `athlete_id=eq.${athleteId}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workout_sessions', filter: `athlete_id=eq.${athleteId}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'check_ins', filter: `athlete_id=eq.${athleteId}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workouts', filter: `athlete_id=eq.${athleteId}` }, load)
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [athleteId]);

  const result = useMemo(() => {
    if (loading) return null;
    return runCoachAdvisor({ profile, measurements, foodLogRows, workoutSessions, checkIns, activeWorkout, windowDays: WINDOW_DAYS });
  }, [loading, profile, measurements, foodLogRows, workoutSessions, checkIns, activeWorkout]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#09090b', color: 'white', fontFamily: 'Manrope, sans-serif', zIndex: 50, overflowY: 'auto', paddingBottom: '60px' }}>
      <div style={{ padding: '20px' }}>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '16px', padding: 0 }}>← Indietro</button>
        <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '40px', lineHeight: 1, margin: '0 0 4px' }}>COACH AI</h1>
        <p style={{ fontSize: '12px', color: '#71717a', margin: '0 0 24px' }}>Analisi automatica di dieta, allenamento e recupero, calcolata dai tuoi dati reali</p>

        {loading && <div style={{ textAlign: 'center', padding: '40px', color: '#71717a', fontSize: '13px' }}>Caricamento…</div>}

        {!loading && result && result.needsGoalConfirmation && (
          <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '24px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: '36px', marginBottom: '12px' }}>🤖</div>
            <div style={{ fontSize: '14px', fontWeight: 800, marginBottom: '8px' }}>Assistente non ancora attivo</div>
            <div style={{ fontSize: '12px', color: '#a1a1aa', lineHeight: 1.6, marginBottom: '18px' }}>
              {result.trendConflictsWithFase
                ? `Il tuo peso nelle ultime ${result.weightTrend?.weeksOfData} settimane non sembra coerente con l'obiettivo impostato: il tuo coach deve confermarlo di nuovo prima che l'assistente possa dare consigli.`
                : 'Il tuo coach deve confermare il tuo obiettivo (fase e livello di attività) prima che l\'assistente possa generare consigli personalizzati per te.'}
            </div>
            {onOpenMessages && (
              <button onClick={onOpenMessages} style={{ background: '#ef4444', color: 'white', border: 'none', borderRadius: '10px', padding: '11px 24px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                Scrivi al coach
              </button>
            )}
          </div>
        )}

        {!loading && result && !result.needsGoalConfirmation && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '18px' }}>
              <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '6px', fontWeight: 'bold' }}>Stato generale</div>
              <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '28px', lineHeight: 1, color: result.status ? (STATUS_COLORS[result.status] || '#a1a1aa') : '#a1a1aa' }}>
                {result.status ? STATUS_LABELS[result.status] : 'Dati insufficienti'}
              </div>
              {result.tdee != null ? (
                <div style={{ fontSize: '12px', color: '#a1a1aa', marginTop: '6px' }}>
                  TDEE stimato {result.tdee} kcal ({result.bmrFormula === 'katch-mcardle' ? 'Katch-McArdle' : 'Mifflin-St Jeor'}) · media loggata {result.intake.avgKcal ?? '–'} kcal
                </div>
              ) : (
                <div style={{ fontSize: '12px', color: '#f59e0b', marginTop: '6px', lineHeight: 1.5 }}>
                  TDEE non calcolabile: chiedi al tuo coach di completare {result.missingRequiredFields.join(', ') || 'i dati mancanti'} nella tua scheda.
                </div>
              )}
              {result.calorieTarget != null && (
                <div style={{ fontSize: '12px', color: '#d4d4d8', marginTop: '4px' }}>
                  Target calorico consigliato: <b style={{ color: 'white' }}>{result.calorieTarget} kcal</b> per l'obiettivo {FASE_LABELS[profile?.fase] || profile?.fase}
                </div>
              )}
              {result.loggingReliability === 'probabile_sottostima' && (
                <div style={{ fontSize: '12px', color: '#f59e0b', marginTop: '10px', display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
                  <span>⚠️</span> Il tuo peso reale implica un bilancio calorico diverso da quello che risulta dal diario: probabilmente manca qualcosa nel tuo diario alimentare.
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              <ScoreCard label="Aderenza" value={result.scores.adherence != null ? `${result.scores.adherence}%` : '–'} />
              <ScoreCard label="Recupero" value={result.scores.recovery != null ? `${result.scores.recovery}%` : '–'} />
              <ScoreCard label="Carico vs intake" value={result.scores.loadVsIntake ? LOAD_FLAG_LABELS[result.scores.loadVsIntake] : '–'} small />
            </div>

            <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', overflow: 'hidden' }}>
              <div style={{ padding: '14px 16px', borderBottom: '1px solid #27272a', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#a1a1aa', fontWeight: 'bold' }}>
                Consigli {result.recommendations.length > 0 && `(${result.recommendations.length})`}
              </div>
              {result.recommendations.length === 0 ? (
                <div style={{ padding: '28px 16px', textAlign: 'center', fontSize: '12px', color: '#52525b', fontStyle: 'italic' }}>Nessun consiglio al momento: i valori sono in linea con l'obiettivo.</div>
              ) : (
                <div>
                  {result.recommendations.map(r => <RecommendationRow key={r.id} rec={r} />)}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ScoreCard({ label, value, small }) {
  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '12px 8px', textAlign: 'center' }}>
      <div style={{ fontSize: small ? '11px' : '18px', fontWeight: 800, color: 'white', lineHeight: 1.2 }}>{value}</div>
      <div style={{ fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.1em', color: '#71717a', marginTop: '4px' }}>{label}</div>
    </div>
  );
}

function RecommendationRow({ rec }) {
  const [expanded, setExpanded] = useState(false);
  const color = rec.severity === 'action' ? '#f87171' : rec.severity === 'warning' ? '#f59e0b' : '#a1a1aa';
  return (
    <div style={{ padding: '14px 16px', borderBottom: '1px solid #27272a' }}>
      <div style={{ fontSize: '13px', color, fontWeight: 600, lineHeight: 1.4 }}>{rec.message}</div>
      <button onClick={() => setExpanded(e => !e)} style={{ background: 'none', border: 'none', color: '#71717a', fontSize: '10px', textDecoration: 'underline', marginTop: '6px', cursor: 'pointer', padding: 0 }}>
        {expanded ? 'Nascondi i numeri' : 'Perché questo consiglio'}
      </button>
      {expanded && (
        <div style={{ fontSize: '10px', color: '#71717a', marginTop: '4px', fontFamily: 'monospace' }}>
          {Object.entries(rec.basis || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </div>
      )}
    </div>
  );
}
