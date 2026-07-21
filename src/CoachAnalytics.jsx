import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft, TrendingUp, AlertCircle, Flame, RefreshCw, Clock, Users, Layers,
} from 'lucide-react';
import { LineChart, Line, BarChart, Bar as RechartsBar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { supabase } from './supabase';
import { normalizeToBlocks, WORKOUT_MODE_LABELS, styles } from './App.jsx';

// ---------- HELPER PURI (stesso algoritmo già usato in HomeView/OverviewTab/AthleteView.jsx) ----------
function weekKey(d) {
  const date = new Date(d);
  const day = (date.getUTCDay() + 6) % 7;
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - day);
  return monday.toISOString().slice(0, 10);
}

function sessionVolume(session) {
  return (session.exercises_data || []).reduce((t, ex) => {
    return t + (ex.sets || []).filter(s => s.done).reduce((t2, s) => t2 + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0);
  }, 0);
}

function computeStreak(dates) {
  if (!dates || dates.length === 0) return 0;
  const weeksSorted = Array.from(new Set(dates.map(weekKey))).sort().reverse();
  // Senza questo controllo, uno streak di settimane consecutive terminato mesi fa (cliente ormai
  // inattivo) risultava comunque "in corso": bastava non aver più allenato la settimana corrente
  // o quella precedente per considerarlo interrotto, non più "attivo".
  const thisWeek = weekKey(new Date());
  const lastWeekDate = new Date(thisWeek);
  lastWeekDate.setUTCDate(lastWeekDate.getUTCDate() - 7);
  const lastWeek = lastWeekDate.toISOString().slice(0, 10);
  if (weeksSorted[0] !== thisWeek && weeksSorted[0] !== lastWeek) return 0;
  let streak = 1;
  let cur = new Date(weeksSorted[0]);
  for (let i = 1; i < weeksSorted.length; i++) {
    const prevWeek = new Date(cur);
    prevWeek.setUTCDate(prevWeek.getUTCDate() - 7);
    if (prevWeek.toISOString().slice(0, 10) === weeksSorted[i]) { streak++; cur = prevWeek; } else break;
  }
  return streak;
}

function groupBy(rows, key) {
  const out = {};
  (rows || []).forEach(r => {
    const k = r[key];
    if (!out[k]) out[k] = [];
    out[k].push(r);
  });
  return out;
}

function isWorkoutActive(w) {
  return !w.expires_at || new Date(w.expires_at).getTime() > Date.now();
}

// ---------- ERROR BOUNDARY (stesso schema di BuilderErrorBoundary in WorkoutBuilder.jsx) ----------
class AnalyticsErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Errore in Analytics coach:', error, info); }
  render() {
    if (this.state.error) {
      return (
        <div className="p-6 text-center">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <div className="text-white font-bold mb-1">Si è verificato un errore nelle analytics</div>
          <div className="text-zinc-400 text-sm mb-4">Nessun dato è stato modificato. Torna indietro e riprova.</div>
          <button onClick={this.props.onRecover} className="px-4 py-2 rounded-xl bg-red-500 text-white font-bold text-sm">Torna indietro</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ---------- COMPONENTI DI PRESENTAZIONE ----------
function KpiTile({ label, value, color }) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-3 flex-1 min-w-[100px]">
      <div className={`text-xl font-extrabold ${color || 'text-white'}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-zinc-500 mt-0.5">{label}</div>
    </div>
  );
}

function SectionCard({ title, icon: Icon, subtitle, children }) {
  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 mb-4">
      <div className="flex items-center gap-1.5 mb-1">
        {Icon && <Icon className="w-3.5 h-3.5 text-red-500" />}
        <div className="text-xs uppercase tracking-wider text-zinc-300 font-semibold">{title}</div>
      </div>
      {subtitle && <div className="text-[11px] text-zinc-500 mb-3">{subtitle}</div>}
      {children}
    </div>
  );
}

function EmptyState({ text }) {
  return <div className="text-center py-8 text-zinc-600 text-xs">{text}</div>;
}

// ---------- CORPO PRINCIPALE ----------
function CoachAnalyticsInner({ clients, onBack }) {
  const [raw, setRaw] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true); setError(null);
      try {
        const [{ data: wRows, error: wErr }, { data: sRows, error: sErr }] = await Promise.all([
          supabase.from('workouts').select('*'),
          supabase.from('workout_sessions').select('*').order('date', { ascending: true }),
        ]);
        if (wErr) throw wErr;
        if (sErr) throw sErr;
        if (!cancelled) setRaw({ workouts: wRows || [], sessions: sRows || [] });
      } catch (err) {
        console.error('Errore caricamento analytics coach:', err);
        if (!cancelled) setError('Impossibile caricare le analytics. Riprova.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [refreshKey]);

  const sessionsByClient = useMemo(() => groupBy(raw?.sessions, 'athlete_id'), [raw]);
  const workoutsByClient = useMemo(() => groupBy(raw?.workouts, 'athlete_id'), [raw]);

  const activeWorkoutByClient = useMemo(() => {
    const out = {};
    Object.entries(workoutsByClient).forEach(([clientId, list]) => {
      const active = list.filter(isWorkoutActive);
      if (active.length === 0) { out[clientId] = null; return; }
      active.sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
      out[clientId] = active[0];
    });
    return out;
  }, [workoutsByClient]);

  const thisWeek = useMemo(() => weekKey(new Date()), []);

  const adherenceRows = useMemo(() => {
    return (clients || []).map(c => {
      const activeW = activeWorkoutByClient[c.id];
      const clientSessions = sessionsByClient[c.id] || [];
      const sessionsThisWeek = clientSessions.filter(s => s.date && weekKey(s.date) === thisWeek).length;
      const expected = activeW && activeW.frequency > 0 ? activeW.frequency : null;
      const hasActive = !!activeW && !!expected;
      const pct = hasActive ? Math.min(100, Math.round((sessionsThisWeek / expected) * 100)) : null;
      return { client: c, hasActive, sessionsThisWeek, expected, pct };
    });
  }, [clients, activeWorkoutByClient, sessionsByClient, thisWeek]);

  const fleetAdherenceAvg = useMemo(() => {
    const withActive = adherenceRows.filter(r => r.hasActive);
    if (withActive.length === 0) return null;
    return Math.round(withActive.reduce((t, r) => t + r.pct, 0) / withActive.length);
  }, [adherenceRows]);

  const adherenceSorted = useMemo(() => {
    return [...adherenceRows].sort((a, b) => {
      if (a.hasActive && b.hasActive) return a.pct - b.pct;
      if (a.hasActive) return -1;
      if (b.hasActive) return 1;
      return 0;
    });
  }, [adherenceRows]);

  const streakRows = useMemo(() => {
    return (clients || []).map(c => {
      const dates = (sessionsByClient[c.id] || []).map(s => s.date).filter(Boolean);
      return { client: c, streak: computeStreak(dates) };
    }).sort((a, b) => b.streak - a.streak);
  }, [clients, sessionsByClient]);

  const atRiskRows = useMemo(() => {
    const now = Date.now();
    return (clients || []).map(c => {
      const dates = (sessionsByClient[c.id] || []).map(s => s.date).filter(Boolean);
      if (dates.length === 0) return { client: c, neverTrained: true, daysSince: null };
      const last = Math.max(...dates.map(d => new Date(d).getTime()));
      const daysSince = Math.floor((now - last) / (24 * 60 * 60 * 1000));
      return { client: c, neverTrained: false, daysSince };
    }).sort((a, b) => {
      if (a.neverTrained && b.neverTrained) return 0;
      if (a.neverTrained) return -1;
      if (b.neverTrained) return 1;
      return b.daysSince - a.daysSince;
    });
  }, [clients, sessionsByClient]);

  const weeklySeries = useMemo(() => {
    const sessions = raw?.sessions || [];
    if (sessions.length === 0) return [];
    const perWeek = {};
    sessions.forEach(s => {
      if (!s.date) return;
      const k = weekKey(s.date);
      if (!perWeek[k]) perWeek[k] = { week: k, volume: 0, count: 0 };
      perWeek[k].volume += sessionVolume(s);
      perWeek[k].count += 1;
    });
    const weeks = Object.keys(perWeek).sort();
    return weeks.slice(-12).map(k => ({
      week: k,
      label: new Date(perWeek[k].week).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }),
      volume: Math.round(perWeek[k].volume),
      count: perWeek[k].count,
    }));
  }, [raw]);

  const modeDistribution = useMemo(() => {
    const counts = {};
    (raw?.workouts || []).filter(isWorkoutActive).forEach(w => {
      normalizeToBlocks(w.exercises).forEach(b => {
        counts[b.mode] = (counts[b.mode] || 0) + 1;
      });
    });
    return Object.entries(counts)
      .map(([mode, count]) => ({ mode, label: WORKOUT_MODE_LABELS[mode] || mode, count }))
      .sort((a, b) => b.count - a.count);
  }, [raw]);

  const maxModeCount = modeDistribution[0]?.count || 1;

  if (loading) {
    return <div className="text-center py-16 text-zinc-500 text-sm">Caricamento analytics...</div>;
  }

  if (error) {
    return (
      <div className="pb-10">
        <button onClick={onBack} className="flex items-center gap-1.5 text-zinc-400 text-sm mb-4 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Indietro
        </button>
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-center">
          <AlertCircle className="w-8 h-8 text-red-400 mx-auto mb-2" />
          <div className="text-red-300 text-sm font-semibold mb-3">{error}</div>
          <button onClick={() => setRefreshKey(k => k + 1)} className="px-4 py-2 rounded-lg bg-red-500 text-white text-xs font-bold">Riprova</button>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-10">
      <div className="flex items-center justify-between mb-4">
        <button onClick={onBack} className="flex items-center gap-1.5 text-zinc-400 text-sm hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Indietro
        </button>
        <button onClick={() => setRefreshKey(k => k + 1)} className="p-2 rounded-lg hover:bg-zinc-800 text-zinc-400" aria-label="Aggiorna" title="Aggiorna">
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      <h1 style={{ fontFamily: styles.fontHeading, fontSize: '36px', lineHeight: 1 }} className="mb-1 text-white">
        Analytics allenamento
      </h1>
      <p className="text-zinc-500 text-xs mb-5">Panoramica aggregata su tutti i clienti</p>

      <div className="flex gap-2 mb-5 flex-wrap">
        <KpiTile
          label="Aderenza media"
          value={fleetAdherenceAvg != null ? `${fleetAdherenceAvg}%` : '–'}
          color={fleetAdherenceAvg == null ? 'text-white' : fleetAdherenceAvg < 60 ? 'text-amber-400' : 'text-emerald-400'}
        />
        <KpiTile label="Clienti" value={(clients || []).length} />
        <KpiTile label="Sessioni ultima sett." value={weeklySeries[weeklySeries.length - 1]?.count ?? 0} />
      </div>

      <SectionCard title="Aderenza settimanale" icon={TrendingUp} subtitle="Sessioni fatte questa settimana vs attese dalla scheda attiva">
        {adherenceSorted.length === 0 ? <EmptyState text="Nessun cliente" /> : (
          <div className="space-y-1.5">
            {adherenceSorted.map(r => (
              <div key={r.client.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-zinc-800 last:border-0">
                <div className="text-sm text-white truncate flex-1">{r.client.name} {r.client.surname || ''}</div>
                {r.hasActive ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="w-20 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div className={`h-full ${r.pct >= 80 ? 'bg-emerald-500' : r.pct >= 50 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${Math.min(100, r.pct)}%` }} />
                    </div>
                    <span className="text-xs font-bold text-zinc-300 w-10 text-right">{r.pct}%</span>
                  </div>
                ) : (
                  <span className="text-[10px] uppercase tracking-wider text-zinc-600 font-bold shrink-0">Nessuna scheda attiva</span>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Costanza (streak)" icon={Flame} subtitle="Settimane consecutive con almeno una sessione">
        {streakRows.length === 0 ? <EmptyState text="Nessun cliente" /> : (
          <div className="space-y-1.5">
            {streakRows.slice(0, 10).map(r => (
              <div key={r.client.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-zinc-800 last:border-0">
                <div className="text-sm text-white truncate flex-1">{r.client.name} {r.client.surname || ''}</div>
                <span className={`text-xs font-bold shrink-0 ${r.streak >= 2 ? 'text-orange-400' : 'text-zinc-600'}`}>
                  {r.streak > 0 ? `${r.streak} sett.` : '–'}
                </span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Clienti a rischio" icon={Clock} subtitle="Giorni dall'ultimo allenamento, dal più inattivo">
        {atRiskRows.length === 0 ? <EmptyState text="Nessun cliente" /> : (
          <div className="space-y-1.5">
            {atRiskRows.slice(0, 10).map(r => (
              <div key={r.client.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-zinc-800 last:border-0">
                <div className="text-sm text-white truncate flex-1">{r.client.name} {r.client.surname || ''}</div>
                <span className={`text-xs font-bold shrink-0 ${r.neverTrained || r.daysSince > 10 ? 'text-red-400' : r.daysSince > 5 ? 'text-amber-400' : 'text-zinc-500'}`}>
                  {r.neverTrained ? 'Mai allenato' : `${r.daysSince}g fa`}
                </span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Volume totale sollevato" icon={TrendingUp} subtitle="Kg totali (peso × ripetizioni), tutti i clienti, ultime settimane">
        {weeklySeries.length === 0 ? <EmptyState text="Nessuna sessione registrata ancora" /> : (
          <ResponsiveContainer width="100%" height={170}>
            <BarChart data={weeklySeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis dataKey="label" stroke="#71717a" fontSize={10} />
              <YAxis stroke="#71717a" fontSize={10} />
              <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: 8, fontSize: 12 }} />
              <RechartsBar dataKey="volume" name="Volume (kg)" fill="#ef4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </SectionCard>

      <SectionCard title="Affluenza allenamenti" icon={Users} subtitle="Numero totale di sessioni registrate per settimana">
        {weeklySeries.length === 0 ? <EmptyState text="Nessuna sessione registrata ancora" /> : (
          <ResponsiveContainer width="100%" height={150}>
            <LineChart data={weeklySeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis dataKey="label" stroke="#71717a" fontSize={10} />
              <YAxis stroke="#71717a" fontSize={10} allowDecimals={false} />
              <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: 8, fontSize: 12 }} />
              <Line type="monotone" dataKey="count" name="Sessioni" stroke="#60a5fa" strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </SectionCard>

      <SectionCard title="Modalità di allenamento in uso" icon={Layers} subtitle="Sulle schede attive, per numero di blocchi">
        {modeDistribution.length === 0 ? <EmptyState text="Nessuna scheda attiva" /> : (
          <div className="space-y-2">
            {modeDistribution.map(m => (
              <div key={m.mode}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-zinc-300 font-semibold">{m.label}</span>
                  <span className="text-zinc-500">{m.count}</span>
                </div>
                <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div className="h-full bg-red-500" style={{ width: `${(m.count / maxModeCount) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

export default function CoachAnalytics(props) {
  const [recoverKey, setRecoverKey] = useState(0);
  return (
    <AnalyticsErrorBoundary key={recoverKey} onRecover={() => setRecoverKey(k => k + 1)}>
      <CoachAnalyticsInner {...props} />
    </AnalyticsErrorBoundary>
  );
}
