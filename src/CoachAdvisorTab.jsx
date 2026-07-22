import React, { useState, useEffect, useMemo } from 'react';
import { Activity, AlertCircle } from 'lucide-react';
import { supabase } from './supabase';
import { styles } from './App.jsx';
import { runCoachAdvisor, supplementGoalLabel, timingSlotLabel } from './coachAdvisor.js';
import { daysOfWeekSummary } from './supplementCatalog.js';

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

  // Il gate di conferma obiettivo riguarda solo dieta/allenamento: la sezione Integrazione resta
  // visibile al coach in entrambi i casi, per esplicita richiesta (deve funzionare anche per
  // clienti senza scheda/piano confermati).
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
        <CoachSupplementsCard athleteId={client.id} />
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

      <CoachSupplementsCard athleteId={client.id} />
    </div>
  );
}

const RELIABILITY_LABELS = { alta: 'Alta', media: 'Media', bassa: 'Bassa' };
const BUCKET_LABELS = { positives: '✅ Punti positivi', improvements: '💡 Da migliorare', tips: '🧭 Suggerimenti', cautions: '⚠️ Attenzioni' };

// Vista di sola lettura per il coach: integratori dichiarati dal cliente, ultima analisi Coach AI
// generata lato atleta e storico delle analisi passate — mai un controllo di scrittura qui, i dati
// sono dichiarati dal cliente stesso (stessa RLS: il coach può leggere via is_my_athlete, non scrivere).
function CoachSupplementsCard({ athleteId }) {
  const [supplements, setSupplements] = useState([]);
  const [analyses, setAnalyses] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!athleteId) { setLoading(false); return; }
    let cancelled = false;
    const load = async () => {
      const [{ data: supp, error: e1 }, { data: an, error: e2 }] = await Promise.all([
        supabase.from('supplements').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false }),
        supabase.from('supplement_analyses').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false }).limit(10),
      ]);
      if (e1) console.error('Errore caricamento integratori cliente:', e1);
      if (e2) console.error('Errore caricamento storico analisi integrazione:', e2);
      if (cancelled) return;
      setSupplements(supp || []);
      setAnalyses(an || []);
      setLoading(false);
    };
    load();
    const channel = supabase
      .channel(`realtime-coach-supplements-${athleteId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplements', filter: `athlete_id=eq.${athleteId}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplement_analyses', filter: `athlete_id=eq.${athleteId}` }, load)
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [athleteId]);

  const latestAnalysis = analyses[0] || null;

  if (loading) {
    return <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-center text-xs text-zinc-500">Caricamento integrazione…</div>;
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-zinc-800 text-xs uppercase tracking-wider text-zinc-400 font-bold">🧪 Integrazione</div>
      <div className="p-4 space-y-3">
        {supplements.length === 0 ? (
          <div className="text-xs text-zinc-600 italic text-center py-2">Il cliente non ha ancora dichiarato integratori.</div>
        ) : (
          <div className="space-y-2">
            {supplements.map(s => (
              <div key={s.id} className="bg-zinc-950 border border-zinc-800 rounded-lg p-2.5">
                <div className="text-xs font-bold text-white">{s.name}{s.brand ? ` · ${s.brand}` : ''}</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  {[
                    s.dosage ? `${s.dosage}${s.dosage_unit ? ' ' + s.dosage_unit : ''}` : null,
                    s.daily_intakes ? `${s.daily_intakes}x/giorno` : null,
                    (s.timing_slots && s.timing_slots.length > 0) ? s.timing_slots.map(timingSlotLabel).join(', ') : null,
                    s.goal ? supplementGoalLabel(s.goal) : null,
                  ].filter(Boolean).join(' · ') || 'Nessun dettaglio aggiuntivo'}
                </div>
                <div className="text-[10px] text-zinc-600 mt-0.5">{daysOfWeekSummary(s.days_of_week)}</div>
                {s.side_effects && <div className="text-[11px] text-amber-400 mt-1">⚠️ {s.side_effects}</div>}
              </div>
            ))}
          </div>
        )}

        {latestAnalysis && (
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold mb-1.5">
              Ultima analisi Coach AI · {new Date(latestAnalysis.created_at).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              {latestAnalysis.reliability && <span> · affidabilità {RELIABILITY_LABELS[latestAnalysis.reliability] || latestAnalysis.reliability}</span>}
            </div>
            <div className="space-y-1.5">
              {Object.entries(BUCKET_LABELS).map(([key, label]) => {
                const items = latestAnalysis.advice?.[key] || [];
                if (items.length === 0) return null;
                return (
                  <div key={key} className="text-[11px] text-zinc-400">
                    <span className="font-semibold text-zinc-300">{label}: </span>
                    {items.map(m => m.message).join(' ')}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {analyses.length > 1 && (
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold mb-1.5">Cronologia analisi</div>
            <div className="flex flex-col gap-1">
              {analyses.slice(1).map(a => (
                <div key={a.id} className="text-[11px] text-zinc-600">
                  {new Date(a.created_at).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  {a.reliability && ` · affidabilità ${RELIABILITY_LABELS[a.reliability] || a.reliability}`}
                </div>
              ))}
            </div>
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
