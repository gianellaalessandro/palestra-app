import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from './supabase.js';
import { runCoachAdvisor, resolveVitals, computeSupplementAdvice, recommendSupplements, composeDosageForEngine } from './coachAdvisor.js';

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
  const [supplements, setSupplements] = useState([]);

  useEffect(() => {
    if (!athleteId) { setLoading(false); return; }
    let cancelled = false;
    const load = async () => {
      const since = new Date(Date.now() - FETCH_DAYS * 86400000).toISOString().slice(0, 10);
      const [{ data: meas }, { data: log }, { data: sess }, { data: ci }, { data: wk }, { data: supp }] = await Promise.all([
        supabase.from('measurements').select('*').eq('athlete_id', athleteId).order('date', { ascending: false }),
        supabase.from('food_log').select('*').eq('user_id', athleteId).gte('log_date', since).order('log_date', { ascending: true }),
        supabase.from('workout_sessions').select('*').eq('athlete_id', athleteId).gte('date', since),
        supabase.from('check_ins').select('*').eq('athlete_id', athleteId).order('date', { ascending: false }).limit(30),
        supabase.from('workouts').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false }),
        supabase.from('supplements').select('*').eq('athlete_id', athleteId).order('created_at', { ascending: false }),
      ]);
      if (cancelled) return;
      setMeasurements(meas || []);
      setFoodLogRows(log || []);
      setWorkoutSessions(sess || []);
      setCheckIns(ci || []);
      setSupplements(supp || []);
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplements', filter: `athlete_id=eq.${athleteId}` }, load)
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [athleteId]);

  const result = useMemo(() => {
    if (loading) return null;
    return runCoachAdvisor({ profile, measurements, foodLogRows, workoutSessions, checkIns, activeWorkout, windowDays: WINDOW_DAYS });
  }, [loading, profile, measurements, foodLogRows, workoutSessions, checkIns, activeWorkout]);

  // I consigli sull'integrazione non dipendono dal gate di conferma obiettivo (result?.needsGoalConfirmation):
  // per esplicita richiesta devono restare disponibili anche a chi non ha una scheda attiva o un
  // piano alimentare assegnato dal coach. Tutto ciò che riguarda la dieta (proteinPerKg, kcal/macro
  // medi, tdee/calorieTarget) arriva da `result` — calcolato da runCoachAdvisor a partire dal diario
  // alimentare REALE (food_log), mai dalla sola presenza di un target assegnato dal coach — così i
  // consigli restano utili anche a chi registra i pasti in autonomia senza alcun piano.
  const vitals = useMemo(() => resolveVitals({ profile, measurements }), [profile, measurements]);
  const proteinPerKg = (result?.intake?.avgProtein != null && vitals.weightKg > 0)
    ? Math.round((result.intake.avgProtein / vitals.weightKg) * 100) / 100 : null;
  const sessionsInWindow = result?.trainingLoad?.sessionsInWindow ?? null;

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

        {!loading && (
          <SupplementAdviceCard
            athleteId={athleteId}
            profile={profile}
            supplements={supplements}
            vitals={vitals}
            proteinPerKg={proteinPerKg}
            sessionsInWindow={sessionsInWindow}
            intake={result?.intake}
            tdee={result?.tdee}
            calorieTarget={result?.calorieTarget}
            onOpenMessages={onOpenMessages}
          />
        )}
      </div>
    </div>
  );
}

const BUCKET_SECTIONS = [
  { key: 'positives', title: '✅ Cosa stai facendo bene' },
  { key: 'improvements', title: '💡 Cosa potresti migliorare' },
  { key: 'tips', title: '🧭 Suggerimenti pratici' },
  { key: 'cautions', title: '⚠️ Eventuali attenzioni' },
];
const RELIABILITY_LABELS = { alta: 'Alta', media: 'Media', bassa: 'Bassa' };

// Card indipendente dal resto del Coach AI (niente gate su obiettivo/scheda): l'atleta preme
// "Analizza", e il motore deterministico di coachAdvisor.js fa due cose distinte:
// 1) recommendSupplements propone una lista ragionata di integratori compatibili col proprio
//    obiettivo (utile anche senza aver ancora dichiarato nulla) — ma solo se il profilo ha i dati
//    minimi indispensabili, altrimenti chiede di completarlo invece di inventare una lista;
// 2) computeSupplementAdvice valuta nello specifico ciò che è già stato dichiarato nella sezione
//    Misure → 🧪 Integrazione. Ogni analisi (quando c'è qualcosa da analizzare) viene salvata come
// riga immutabile in supplement_analyses — è così che nasce lo storico che il coach può consultare.
function SupplementAdviceCard({ athleteId, profile, supplements, vitals, proteinPerKg, sessionsInWindow, intake, tdee, calorieTarget, onOpenMessages }) {
  const [advice, setAdvice] = useState(null);
  const [recommendation, setRecommendation] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const analyzingRef = useRef(false);

  const analizza = async () => {
    if (analyzingRef.current) return;
    analyzingRef.current = true; setAnalyzing(true);
    setHistoryError(false);
    try {
      const rec = recommendSupplements({
        profile, weightKg: vitals.weightKg, heightCm: vitals.heightCm, age: vitals.age,
        gender: vitals.gender, leanMassKg: vitals.leanMassKg, sessionsInWindow,
        avgKcal: intake?.avgKcal, avgProtein: intake?.avgProtein, avgCarbs: intake?.avgCarbs,
        avgFat: intake?.avgFat, daysLogged: intake?.daysLogged, tdee, calorieTarget,
        existingSupplements: supplements,
      });
      setRecommendation(rec);
      if (rec.needsProfileData) { setAdvice(null); return; }

      // Il dosaggio raccolto dal form nuovo arriva come quantità+unità separate (dosage +
      // dosage_unit): solo le unità di peso (g/mg) diventano un testo interpretabile dal motore,
      // le altre (capsule/compresse/misurini/ml) restano senza giudizio numerico, mai un peso
      // indovinato. Le righe legacy (dosage_unit assente) passano invariate: erano già testo libero.
      const supplementsForEngine = supplements.map(s => ({
        ...s,
        dosage: s.dosage_unit ? composeDosageForEngine(s.dosage, s.dosage_unit) : s.dosage,
      }));
      const result = supplements.length > 0 ? computeSupplementAdvice({
        age: vitals.age, gender: vitals.gender, weightKg: vitals.weightKg,
        proteinPerKg, sessionsInWindow, supplements: supplementsForEngine,
      }) : null;
      setAdvice(result);
      if (result) {
        // Il consiglio sopra resta valido anche se questo insert fallisce: è solo lo storico
        // consultabile dal coach a non aggiornarsi, non l'analisi appena mostrata all'atleta —
        // per questo un avviso non bloccante invece di un alert che nasconderebbe il risultato.
        const { error } = await supabase.from('supplement_analyses').insert({
          athlete_id: athleteId,
          snapshot: supplements.map(s => ({ name: s.name, brand: s.brand, dosage: s.dosage, timing_slots: s.timing_slots, goal: s.goal })),
          advice: result,
          reliability: result.reliability,
        });
        if (error) { console.error('Errore salvataggio analisi integrazione:', error); setHistoryError(true); }
      }
    } finally {
      analyzingRef.current = false; setAnalyzing(false);
    }
  };

  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '18px', marginTop: '16px' }}>
      <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '10px', fontWeight: 'bold' }}>🧪 Integrazione</div>

      <div style={{ fontSize: '12px', color: '#a1a1aa', marginBottom: '14px', lineHeight: 1.5 }}>
        {supplements.length === 0
          ? 'Non hai ancora dichiarato integratori. Analizza comunque per ricevere consigli in base al tuo obiettivo, oppure aggiungili prima da Misure per un riscontro ancora più preciso.'
          : `${supplements.length} integrat${supplements.length === 1 ? 'ore dichiarato' : 'ori dichiarati'}. Analizza per ricevere consigli educativi personalizzati.`}
      </div>
      <button onClick={analizza} disabled={analyzing}
        style={{ width: '100%', padding: '13px', borderRadius: '10px', border: 'none', background: '#ef4444', color: 'white', fontWeight: 'bold', fontSize: '13px', cursor: analyzing ? 'default' : 'pointer', opacity: analyzing ? 0.6 : 1, marginBottom: (recommendation || advice) ? '16px' : 0 }}>
        {analyzing ? 'Analisi in corso…' : 'Analizza la mia integrazione'}
      </button>

      {recommendation && recommendation.needsProfileData && (
        <div style={{ background: '#09090b', border: '1px solid #27272a', borderRadius: '10px', padding: '14px', fontSize: '12px', color: '#a1a1aa', lineHeight: 1.6 }}>
          <div style={{ fontWeight: 700, color: 'white', marginBottom: '6px' }}>Per poterti dare consigli più precisi sugli integratori ho bisogno di alcune informazioni aggiuntive.</div>
          {recommendation.missingRequiredFields.length > 0 && (
            <div style={{ marginBottom: recommendation.needsGoalConfirmation ? '8px' : 0 }}>
              Completa il tuo profilo con {recommendation.missingRequiredFields.join(', ')}: questo mi permetterà di fornirti consigli molto più precisi e adatti alle tue esigenze.
            </div>
          )}
          {recommendation.needsGoalConfirmation && (
            <div>Il tuo coach deve inoltre confermare il tuo obiettivo prima che l'assistente possa consigliarti integratori davvero pertinenti.</div>
          )}
          {onOpenMessages && (
            <button onClick={onOpenMessages} style={{ marginTop: '12px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '8px', padding: '9px 18px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
              Scrivi al coach
            </button>
          )}
        </div>
      )}

      {recommendation && !recommendation.needsProfileData && (
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '12px', color: '#d4d4d8', lineHeight: 1.6, marginBottom: '12px' }}>
            In base al tuo obiettivo attuale (<b style={{ color: 'white' }}>{recommendation.goalLabel}</b>), ecco gli integratori che potrebbero esserti più utili.
          </div>
          {recommendation.recommendations.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#d4d4d8', marginBottom: '6px' }}>💊 Integratori consigliati</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {recommendation.recommendations.map(item => <SupplementInfoCard key={item.key} item={item} />)}
              </div>
            </div>
          )}
          {recommendation.alreadyTaking.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#d4d4d8', marginBottom: '6px' }}>✅ Già presenti nella tua integrazione</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {recommendation.alreadyTaking.map(item => (
                  <div key={item.key} style={{ fontSize: '12px', color: '#a1a1aa', lineHeight: 1.5, background: '#09090b', border: '1px solid #27272a', borderRadius: '8px', padding: '8px 10px' }}>
                    Hai già inserito <b style={{ color: 'white' }}>{item.displayName}</b>: non te lo riproponiamo come nuovo consiglio. Trovi un'analisi nel dettaglio, incluso se l'obiettivo che gli hai assegnato è coerente, più sotto.
                  </div>
                ))}
              </div>
            </div>
          )}
          {recommendation.recommendations.length === 0 && recommendation.alreadyTaking.length > 0 && (
            <div style={{ fontSize: '12px', color: '#52525b', fontStyle: 'italic', marginBottom: '10px' }}>Hai già dichiarato tutti gli integratori più rilevanti per questo obiettivo.</div>
          )}
          {recommendation.nutritionSummary && recommendation.nutritionSummary.messages.length > 0 && (
            <div style={{ marginBottom: '10px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#d4d4d8', marginBottom: '6px' }}>📊 La tua alimentazione (dati reali dal diario)</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {recommendation.nutritionSummary.messages.map(m => (
                  <div key={m.id} style={{ fontSize: '12px', color: m.severity === 'action' ? '#f59e0b' : '#a1a1aa', lineHeight: 1.5, background: '#09090b', border: '1px solid #27272a', borderRadius: '8px', padding: '8px 10px' }}>
                    {m.message}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {advice && (
        <div>
          {advice.reliability && (
            <div style={{ fontSize: '11px', color: '#71717a', marginBottom: '12px' }}>
              Livello di affidabilità del consiglio: <b style={{ color: 'white' }}>{RELIABILITY_LABELS[advice.reliability] || advice.reliability}</b>
            </div>
          )}
          {BUCKET_SECTIONS.map(({ key, title }) => advice[key] && advice[key].length > 0 && (
            <div key={key} style={{ marginBottom: '14px' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#d4d4d8', marginBottom: '6px' }}>{title}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {advice[key].map((m, i) => (
                  <div key={i} style={{ fontSize: '12px', color: '#a1a1aa', lineHeight: 1.5, background: '#09090b', border: '1px solid #27272a', borderRadius: '8px', padding: '8px 10px' }}>
                    {m.supplement && <span style={{ color: '#71717a' }}>{m.supplement}: </span>}
                    {m.message}
                  </div>
                ))}
              </div>
            </div>
          ))}
          {advice.unrecognized.length > 0 && (
            <div style={{ fontSize: '11px', color: '#52525b', marginBottom: '10px', lineHeight: 1.5 }}>
              Non ancora coperti da queste regole: {advice.unrecognized.join(', ')}. Parlane con il tuo coach o un professionista.
            </div>
          )}
          {historyError && (
            <div style={{ fontSize: '11px', color: '#f59e0b', marginBottom: '10px', lineHeight: 1.5 }}>
              ⚠️ Il consiglio qui sopra è corretto, ma non è stato possibile salvarlo nello storico. Riprova più tardi se vuoi che il tuo coach lo veda in cronologia.
            </div>
          )}
        </div>
      )}

      {(recommendation && !recommendation.needsProfileData) && (
        <div style={{ fontSize: '10px', color: '#52525b', lineHeight: 1.5, marginTop: '4px' }}>{recommendation.disclaimer}</div>
      )}
    </div>
  );
}

function SupplementInfoCard({ item }) {
  return (
    <div style={{ background: '#09090b', border: '1px solid #27272a', borderRadius: '8px', padding: '10px 12px' }}>
      <div style={{ fontSize: '13px', fontWeight: 700, color: 'white', marginBottom: '4px' }}>{item.displayName}</div>
      <div style={{ fontSize: '12px', color: '#a1a1aa', lineHeight: 1.5 }}>{item.why}</div>
      <div style={{ fontSize: '11px', color: '#71717a', marginTop: '4px' }}><b style={{ color: '#a1a1aa' }}>Beneficio: </b>{item.benefit}</div>
      <div style={{ fontSize: '11px', color: '#71717a', marginTop: '2px' }}><b style={{ color: '#a1a1aa' }}>Momento: </b>{item.timing}</div>
      {item.note && <div style={{ fontSize: '11px', color: '#71717a', marginTop: '2px', fontStyle: 'italic' }}>{item.note}</div>}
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
