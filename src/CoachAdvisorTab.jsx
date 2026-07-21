import React, { useState, useEffect, useMemo } from 'react';
import { Activity, AlertCircle } from 'lucide-react';
import { supabase } from './supabase';
import { styles } from './App.jsx';
import { runCoachAdvisor } from './coachAdvisor.js';

const WINDOW_DAYS = 28;
const FETCH_DAYS = 60; // finestra più ampia del calcolo: copre anche il periodo precedente per il trend

const FASE_OPTIONS = [
  { id: 'bulk', label: 'Bulk' },
  { id: 'mantenimento', label: 'Mantenimento' },
  { id: 'cut', label: 'Cut' },
];
const ACTIVITY_OPTIONS = [
  { id: 'sedentario', label: 'Sedentario' },
  { id: 'leggero', label: 'Leggero' },
  { id: 'moderato', label: 'Moderato' },
  { id: 'attivo', label: 'Attivo' },
  { id: 'molto_attivo', label: 'Molto attivo' },
];
const STATUS_LABELS = { deficit: 'Deficit', mantenimento: 'Normocalorica', surplus: 'Surplus' };
const STATUS_COLORS = { deficit: 'text-sky-400', mantenimento: 'text-emerald-400', surplus: 'text-amber-400' };
const LOAD_FLAG_LABELS = {
  carico_alto_intake_basso: 'Carico alto, intake basso',
  intake_alto_carico_basso: 'Intake alto, carico basso',
  bilanciato: 'Bilanciato',
};

export default function CoachAdvisorTab({ client, measurements, workouts, sessions, checkIns, onConfirmGoal }) {
  const [foodLogRows, setFoodLogRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [confirmFase, setConfirmFase] = useState(client.fase || 'bulk');
  const [confirmActivity, setConfirmActivity] = useState(client.activityLevel || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const since = new Date(Date.now() - FETCH_DAYS * 86400000).toISOString().slice(0, 10);
      const { data, error } = await supabase.from('food_log').select('*')
        .eq('user_id', client.id).gte('log_date', since).order('log_date', { ascending: true });
      if (error) console.error('Errore caricamento diario per assistente coach:', error);
      if (!cancelled) { setFoodLogRows(data || []); setLoading(false); }
    };
    load();
    const channel = supabase
      .channel(`realtime-advisor-${client.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'food_log', filter: `user_id=eq.${client.id}` }, load)
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [client.id]);

  // Adatta le forme locali (measurements con body.*, sessions raggruppate per scheda) al
  // formato piatto atteso da coachAdvisor.js, che resta deliberatamente ignaro della UI.
  const flatMeasurements = useMemo(() => (measurements || []).map(m => ({
    date: m.date, weight: m.body?.weight ?? null, height: m.body?.height ?? null, lean_mass: m.body?.leanMass ?? null,
  })), [measurements]);

  const flatSessions = useMemo(() => Object.values(sessions || {}).flat().map(s => ({
    date: s.date, exercises_data: s.exerciseLogs || [],
  })), [sessions]);

  const activeWorkout = useMemo(() => {
    const now = Date.now();
    const active = (workouts || []).filter(w => !w.expiresAt || w.expiresAt > now);
    if (active.length === 0) return null;
    active.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    return active[0];
  }, [workouts]);

  const profile = useMemo(() => ({
    birth_date: client.dob || null, gender: client.gender || null,
    fase: client.fase || 'bulk', activity_level: client.activityLevel || null,
    ai_goal_confirmed_at: client.aiGoalConfirmedAt || null,
  }), [client]);

  const result = useMemo(() => {
    if (loading) return null;
    return runCoachAdvisor({
      profile, measurements: flatMeasurements, foodLogRows, workoutSessions: flatSessions,
      checkIns, activeWorkout, windowDays: WINDOW_DAYS,
    });
  }, [loading, profile, flatMeasurements, foodLogRows, flatSessions, checkIns, activeWorkout]);

  const handleConfirm = async () => {
    setSaving(true);
    await onConfirmGoal(confirmFase, confirmActivity || null);
    setSaving(false);
  };

  if (loading || !result) {
    return <div className="text-center py-16 text-zinc-500 text-sm">Caricamento...</div>;
  }

  if (result.needsGoalConfirmation) {
    return (
      <div className="space-y-4">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <Activity className="w-4 h-4 text-red-500" />
            <div className="text-sm font-bold text-white">Conferma l'obiettivo per attivare l'assistente</div>
          </div>
          {result.trendConflictsWithFase ? (
            <div className="text-xs text-amber-400 mb-3">
              Il peso registrato nelle ultime {result.weightTrend?.weeksOfData} settimane non sembra coerente con la fase dichiarata ({client.fase}): conferma di nuovo l'obiettivo prima di ricevere consigli.
            </div>
          ) : (
            <div className="text-xs text-zinc-500 mb-3">
              L'assistente genera consigli numerici solo dopo una conferma esplicita dell'obiettivo, non si fida di un valore mai impostato.
            </div>
          )}
          <div className="mb-3">
            <label className="text-[10px] uppercase tracking-[0.15em] text-white font-bold mb-1.5 block">Fase nutrizionale</label>
            <div className="grid grid-cols-3 gap-1.5">
              {FASE_OPTIONS.map(o => (
                <button key={o.id} onClick={() => setConfirmFase(o.id)}
                  className={`py-2.5 rounded-lg text-xs font-bold transition ${confirmFase === o.id ? 'bg-red-500 text-white shadow-lg shadow-red-500/30' : 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'}`}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mb-4">
            <label className="text-[10px] uppercase tracking-[0.15em] text-white font-bold mb-1.5 block">Livello di attività</label>
            <div className="grid grid-cols-3 gap-1.5">
              {ACTIVITY_OPTIONS.map(o => (
                <button key={o.id} onClick={() => setConfirmActivity(o.id)}
                  className={`py-2.5 rounded-lg text-xs font-bold transition ${confirmActivity === o.id ? 'bg-red-500 text-white shadow-lg shadow-red-500/30' : 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'}`}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <button onClick={handleConfirm} disabled={saving} className="w-full py-3 rounded-xl bg-red-500 text-white font-bold text-sm disabled:opacity-50">
            {saving ? 'Salvataggio...' : 'Conferma obiettivo'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
        <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-1">Stato generale</div>
        <div className={`text-2xl font-black ${STATUS_COLORS[result.status] || 'text-zinc-500'}`} style={{ fontFamily: styles.fontHeading }}>
          {STATUS_LABELS[result.status] || 'Dati insufficienti'}
        </div>
        {result.tdee != null ? (
          <div className="text-xs text-zinc-500 mt-1">
            TDEE stimato {result.tdee} kcal ({result.bmrFormula === 'katch-mcardle' ? 'Katch-McArdle' : 'Mifflin-St Jeor'}) · media loggata {result.intake.avgKcal ?? '–'} kcal
          </div>
        ) : (
          <div className="text-xs text-amber-400 mt-1">
            TDEE non calcolabile: manca{result.missingRequiredFields.length === 1 ? '' : 'no'} {result.missingRequiredFields.join(', ') || 'un dato obbligatorio'} (scheda Misure).
          </div>
        )}
        {result.calorieTarget != null && (
          <div className="text-xs text-zinc-400 mt-1">
            Target calorico consigliato: <span className="text-white font-bold">{result.calorieTarget} kcal</span> per l'obiettivo {FASE_OPTIONS.find(f => f.id === (client.fase || 'bulk'))?.label || 'Bulk'}
          </div>
        )}
        {result.loggingReliability === 'probabile_sottostima' && (
          <div className="text-xs text-amber-400 mt-2 flex items-start gap-1">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> Il diario è probabilmente incompleto: il peso reale implica un bilancio diverso da quello loggato.
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-xl font-extrabold text-white">{result.scores.adherence != null ? `${result.scores.adherence}%` : '–'}</div>
          <div className="text-[9px] uppercase tracking-wider text-zinc-500 mt-0.5">Aderenza</div>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-xl font-extrabold text-white">{result.scores.recovery != null ? `${result.scores.recovery}%` : '–'}</div>
          <div className="text-[9px] uppercase tracking-wider text-zinc-500 mt-0.5">Recupero</div>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-center">
          <div className="text-[11px] font-extrabold text-white leading-tight">{result.scores.loadVsIntake ? LOAD_FLAG_LABELS[result.scores.loadVsIntake] : '–'}</div>
          <div className="text-[9px] uppercase tracking-wider text-zinc-500 mt-1">Carico vs intake</div>
        </div>
      </div>

      <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-400 font-bold">
          Consigli {result.recommendations.length > 0 && `(${result.recommendations.length})`}
        </div>
        {result.recommendations.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-zinc-600 italic">Nessun consiglio al momento: i valori sono in linea con l'obiettivo.</div>
        ) : (
          <div className="divide-y divide-zinc-800">
            {result.recommendations.map(r => <RecommendationRow key={r.id} rec={r} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function RecommendationRow({ rec }) {
  const [expanded, setExpanded] = useState(false);
  const color = rec.severity === 'action' ? 'text-red-400' : rec.severity === 'warning' ? 'text-amber-400' : 'text-zinc-400';
  return (
    <div className="px-4 py-3">
      <div className={`text-sm ${color} font-medium`}>{rec.message}</div>
      <button onClick={() => setExpanded(e => !e)} className="text-[10px] text-zinc-500 mt-1 underline">
        {expanded ? 'Nascondi i numeri' : 'Perché questo consiglio'}
      </button>
      {expanded && (
        <div className="text-[10px] text-zinc-500 mt-1 font-mono">
          {Object.entries(rec.basis || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </div>
      )}
    </div>
  );
}
