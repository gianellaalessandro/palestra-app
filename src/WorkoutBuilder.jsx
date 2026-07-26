import React, { useState, useCallback, useRef, useEffect, memo } from 'react';
import {
  Plus, X, Trash2, Copy, Clipboard, GripVertical, ChevronUp, ChevronDown,
  Save, Search, Dumbbell, Clock, Timer, Repeat, Layers, Play, TrendingDown,
  TrendingUp, Activity, FileText, Settings, Image as ImageIcon, Target,
  AlertCircle, Zap, Infinity as InfinityIcon, Flame, ListChecks,
} from 'lucide-react';
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Field, uid, styles, ExercisePicker, resizeImageToDataUrl,
  MUSCLE_LABELS, normalizeToBlocks, toExerciseEntry, describeBlockConfig,
} from './App.jsx';

// ---------- COSTANTI ----------
export const WORKOUT_MODES = [
  { id: 'classic', label: 'Serie e Ripetizioni', hint: 'Classica: serie, rip, peso, RPE/RIR', icon: Dumbbell, minEx: 1, maxEx: 1 },
  { id: 'tempo', label: 'A Tempo', hint: '40" lavoro / 20" recupero', icon: Clock, minEx: 1, maxEx: 1 },
  { id: 'tabata', label: 'Tabata', hint: '20" lavoro / 10" recupero', icon: Flame, minEx: 1, maxEx: 1 },
  { id: 'emom', label: 'EMOM', hint: 'Every Minute On the Minute', icon: Timer, minEx: 1, maxEx: null },
  { id: 'amrap', label: 'AMRAP', hint: 'As Many Rounds As Possible', icon: InfinityIcon, minEx: 1, maxEx: null },
  { id: 'fortime', label: 'For Time', hint: 'Nel minor tempo possibile', icon: Play, minEx: 1, maxEx: null },
  { id: 'circuit', label: 'Circuito', hint: 'Più esercizi, più giri', icon: Repeat, minEx: 2, maxEx: null },
  { id: 'superset', label: 'Superset', hint: '2 esercizi senza recupero', icon: Layers, minEx: 2, maxEx: 2 },
  { id: 'triset', label: 'Triset', hint: '3 esercizi consecutivi', icon: Layers, minEx: 3, maxEx: 3 },
  { id: 'giant', label: 'Giant Set', hint: '4+ esercizi consecutivi', icon: Layers, minEx: 4, maxEx: null },
  { id: 'dropset', label: 'Dropset', hint: 'Peso a scalare', icon: TrendingDown, minEx: 1, maxEx: 1 },
  { id: 'restpause', label: 'Rest Pause', hint: 'Mini serie ravvicinate', icon: Activity, minEx: 1, maxEx: 1 },
  { id: 'cluster', label: 'Cluster Set', hint: 'Micro recuperi tra ripetizioni', icon: ListChecks, minEx: 1, maxEx: 1 },
  { id: 'pyramid', label: 'Piramidale', hint: 'Crescente / decrescente / doppia', icon: TrendingUp, minEx: 1, maxEx: 1 },
  { id: 'ladder', label: 'Ladder', hint: 'Ripetizioni a scaletta', icon: ChevronUp, minEx: 1, maxEx: 1 },
  { id: 'isometric', label: 'Isometria', hint: 'Tempo di mantenimento', icon: Target, minEx: 1, maxEx: 1 },
  { id: 'free', label: 'Allenamento Libero', hint: 'Solo esercizi e note', icon: FileText, minEx: 1, maxEx: null },
];
const MODES_BY_ID = Object.fromEntries(WORKOUT_MODES.map(m => [m.id, m]));

export const INTENSITY_TECHNIQUES = [
  'Dropset', 'Rest Pause', 'Superset', 'Triset', 'Giant Set', 'Strip Set',
  'Cluster', 'Forced Reps', 'Negative', 'Cheat Reps', 'Isometria', 'Parziali',
  '21s', 'Myo Reps', 'Pre Exhaust', 'Post Exhaust',
];

const MODE_CONFIG_SCHEMA = {
  classic: [], free: [],
  tempo: [
    { key: 'workSec', label: 'Durata lavoro (sec)', type: 'number', default: 40 },
    { key: 'restSec', label: 'Recupero (sec)', type: 'number', default: 20 },
    { key: 'rounds', label: 'N. giri (opzionale)', type: 'number', default: '' },
  ],
  tabata: [
    { key: 'workSec', label: 'Lavoro (sec)', type: 'number', default: 20 },
    { key: 'restSec', label: 'Recupero (sec)', type: 'number', default: 10 },
    { key: 'rounds', label: 'Round', type: 'number', default: 8 },
    { key: 'series', label: 'Serie', type: 'number', default: 1 },
  ],
  emom: [
    { key: 'totalMinutes', label: 'Durata totale (min)', type: 'number', default: 10 },
    { key: 'repsPerMinute', label: 'Ripetizioni per minuto', type: 'text', default: '' },
  ],
  amrap: [
    { key: 'durationSec', label: 'Durata (sec)', type: 'number', default: 600 },
  ],
  fortime: [
    { key: 'target', label: 'Obiettivo', type: 'text', default: '' },
    { key: 'rounds', label: 'N. round', type: 'number', default: '' },
  ],
  circuit: [
    { key: 'rounds', label: 'N. giri', type: 'number', default: 3 },
    { key: 'restBetweenExercises', label: 'Recupero tra esercizi (sec)', type: 'number', default: 15 },
    { key: 'restBetweenRounds', label: 'Recupero tra giri (sec)', type: 'number', default: 60 },
  ],
  superset: [{ key: 'finalRest', label: 'Recupero finale (sec)', type: 'number', default: 60 }],
  triset: [{ key: 'finalRest', label: 'Recupero finale (sec)', type: 'number', default: 60 }],
  giant: [{ key: 'finalRest', label: 'Recupero finale (sec)', type: 'number', default: 60 }],
  pyramid: [
    { key: 'style', label: 'Tipo', type: 'select', options: [{ v: 'asc', l: 'Crescente' }, { v: 'desc', l: 'Decrescente' }, { v: 'double', l: 'Doppia piramide' }], default: 'asc' },
    { key: 'steps', label: 'N. gradini', type: 'number', default: 4 },
    { key: 'startReps', label: 'Ripetizioni iniziali', type: 'number', default: 12 },
    { key: 'repStep', label: 'Variazione rip. per gradino', type: 'number', default: 2 },
    { key: 'startWeight', label: 'Peso iniziale (kg, opz.)', type: 'number', default: '' },
    { key: 'weightStep', label: 'Variazione peso per gradino (kg)', type: 'number', default: '' },
  ],
  ladder: [
    { key: 'start', label: 'Ripetizioni iniziali', type: 'number', default: 2 },
    { key: 'end', label: 'Ripetizioni finali', type: 'number', default: 10 },
    { key: 'step', label: 'Incremento', type: 'number', default: 2 },
    { key: 'updown', label: 'Sali e poi scendi', type: 'checkbox', default: false },
  ],
  dropset: [], restpause: [], cluster: [], isometric: [],
};

// ---------- CALCOLI AUTOMATICI ----------
export function computePyramidSets(config) {
  // Limite di sicurezza: un valore anomalo digitato per errore (es. uno zero di troppo) non
  // deve generare un array enorme e bloccare l'anteprima o la sessione live.
  const steps = Math.min(200, Math.max(1, parseInt(config.steps) || 4));
  const startReps = parseFloat(config.startReps) || 12;
  const repStep = parseFloat(config.repStep) || 2;
  const startWeight = parseFloat(config.startWeight) || 0;
  const weightStep = parseFloat(config.weightStep) || 0;
  // crescente: rip decrescono, peso sale; decrescente: rip crescono, peso scende
  const ascending = Array.from({ length: steps }, (_, i) => ({
    reps: Math.max(1, Math.round(startReps - i * repStep)),
    weight: startWeight ? Math.round((startWeight + i * weightStep) * 10) / 10 : null,
  }));
  const descending = Array.from({ length: steps }, (_, i) => ({
    reps: Math.max(1, Math.round(startReps + i * repStep)),
    weight: startWeight ? Math.round((startWeight - i * weightStep) * 10) / 10 : null,
  }));
  if (config.style === 'desc') return descending;
  if (config.style === 'double') return [...ascending, ...ascending.slice(0, -1).reverse()];
  return ascending;
}

export function computeLadderSequence(config) {
  // Limite di sicurezza: un intervallo enorme con passo piccolo (es. 1 -> 999999) non deve
  // generare una sequenza enorme e bloccare l'anteprima o la sessione live.
  const MAX_RUNGS = 500;
  const start = parseInt(config.start) || 2;
  const end = parseInt(config.end) || 10;
  const step = Math.max(1, parseInt(config.step) || 2);
  const seq = [];
  if (start <= end) { for (let r = start; r <= end && seq.length < MAX_RUNGS; r += step) seq.push(r); }
  else { for (let r = start; r >= end && seq.length < MAX_RUNGS; r -= step) seq.push(r); }
  if (config.updown && seq.length > 1) return [...seq, ...seq.slice(0, -1).reverse()];
  return seq;
}

// ---------- FABBRICHE ----------
function createExerciseEntry() {
  return toExerciseEntry({});
}
function defaultConfigFor(mode) {
  const schema = MODE_CONFIG_SCHEMA[mode] || [];
  const cfg = {};
  schema.forEach(f => { cfg[f.key] = f.default; });
  return cfg;
}
export function createBlock(mode) {
  const meta = MODES_BY_ID[mode] || MODES_BY_ID.classic;
  const count = Math.max(1, meta.minEx || 1);
  return {
    id: uid(),
    mode,
    config: defaultConfigFor(mode),
    exercises: Array.from({ length: count }, () => createExerciseEntry()),
  };
}

// ---------- VALIDAZIONE ----------
export function validateWorkout(name, blocks) {
  const errors = [];
  if (!name || !name.trim()) errors.push('Il nome della scheda è obbligatorio.');
  if (!blocks || blocks.length === 0) errors.push('Aggiungi almeno un blocco/esercizio alla scheda.');
  (blocks || []).forEach((b, i) => {
    const meta = MODES_BY_ID[b.mode] || MODES_BY_ID.classic;
    const named = (b.exercises || []).filter(e => e.name?.trim());
    if (named.length < (meta.minEx || 1)) {
      errors.push(`Blocco ${i + 1} (${meta.label}): servono almeno ${meta.minEx} esercizi con nome.`);
    }
  });
  return errors;
}

export function cleanBlocks(blocks) {
  return (blocks || [])
    .map(b => ({ ...b, exercises: (b.exercises || []).filter(e => e.name?.trim()) }))
    .filter(b => b.exercises.length > 0);
}

// ---------- ERROR BOUNDARY ----------
class BuilderErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Errore nel Costruttore Schede:', error, info); }
  render() {
    if (this.state.error) {
      return (
        <div className="p-6 text-center">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <div className="text-white font-bold mb-1">Si è verificato un errore nel costruttore</div>
          <div className="text-zinc-400 text-sm mb-4">La scheda già salvata non è stata persa, ma le modifiche fatte da quando l'hai aperta andranno rifatte. Torna indietro e riprova; se il problema persiste, esci e rientra nella scheda.</div>
          <button onClick={this.props.onRecover} className="px-4 py-2 rounded-xl bg-red-500 text-white font-bold text-sm">Torna alla scheda</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ---------- CHIP TECNICHE DI INTENSITÀ ----------
const IntensityChips = memo(function IntensityChips({ selected, onChange }) {
  const toggle = (t) => onChange(selected.includes(t) ? selected.filter(x => x !== t) : [...selected, t]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {INTENSITY_TECHNIQUES.map(t => (
        <button
          key={t}
          type="button"
          onClick={() => toggle(t)}
          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${selected.includes(t) ? 'bg-red-500 border-red-500 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-400'}`}
        >{t}</button>
      ))}
    </div>
  );
});

// ---------- CAMPI CONFIG DI BLOCCO (schema-driven) ----------
function BlockConfigFields({ mode, config, onChange }) {
  const schema = MODE_CONFIG_SCHEMA[mode] || [];
  if (schema.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2 mb-3">
      {schema.map(f => (
        <div key={f.key} className={f.type === 'select' ? 'col-span-2' : ''}>
          <label className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold mb-1 block">{f.label}</label>
          {f.type === 'select' ? (
            <div className="grid grid-cols-3 gap-1">
              {f.options.map(o => (
                <button
                  key={o.v}
                  type="button"
                  onClick={() => onChange({ ...config, [f.key]: o.v })}
                  className={`py-1.5 rounded-lg text-[10px] font-bold ${((config[f.key] ?? f.default) === o.v) ? 'bg-red-500 text-white' : 'bg-zinc-800 text-zinc-400'}`}
                >{o.l}</button>
              ))}
            </div>
          ) : f.type === 'checkbox' ? (
            <button
              type="button"
              onClick={() => onChange({ ...config, [f.key]: !(config[f.key] ?? f.default) })}
              className={`w-full py-2 rounded-lg text-xs font-bold ${(config[f.key] ?? f.default) ? 'bg-red-500 text-white' : 'bg-zinc-800 text-zinc-400'}`}
            >{(config[f.key] ?? f.default) ? 'Sì' : 'No'}</button>
          ) : (
            <input
              type={f.type}
              value={config[f.key] ?? f.default}
              onChange={e => onChange({ ...config, [f.key]: f.type === 'number' ? (e.target.value === '' ? '' : parseFloat(e.target.value)) : e.target.value })}
              className="w-full bg-black/40 border border-zinc-700/60 rounded-lg px-2.5 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
            />
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- ANTEPRIMA SERIE AUTOMATICHE (piramidale / ladder) ----------
function AutoSetsPreview({ mode, config }) {
  if (mode === 'pyramid') {
    const sets = computePyramidSets(config);
    return (
      <div className="bg-black/30 border border-zinc-800 rounded-lg p-2 mb-3 text-[11px] text-zinc-300">
        <span className="text-zinc-500 uppercase tracking-wider font-bold text-[9px] block mb-1">Serie generate automaticamente</span>
        {sets.map((s, i) => `${s.reps} rip${s.weight ? ` × ${s.weight}kg` : ''}`).join('  →  ')}
      </div>
    );
  }
  if (mode === 'ladder') {
    const seq = computeLadderSequence(config);
    return (
      <div className="bg-black/30 border border-zinc-800 rounded-lg p-2 mb-3 text-[11px] text-zinc-300">
        <span className="text-zinc-500 uppercase tracking-wider font-bold text-[9px] block mb-1">Sequenza ripetizioni</span>
        {seq.join(' → ')}
      </div>
    );
  }
  return null;
}

// ---------- CAMPI SPECIFICI PER-ESERCIZIO (dropset / rest pause / cluster / isometria) ----------
function SpecialExerciseFields({ mode, ex, onChange }) {
  if (mode === 'dropset') {
    const v = ex.dropset || {};
    const set = (k, val) => onChange({ ...ex, dropset: { ...v, [k]: val } });
    return (
      <div className="grid grid-cols-3 gap-2 mb-2">
        <Field label="Peso iniziale" type="number" value={v.startWeight} onChange={val => set('startWeight', val)} suffix="kg" />
        <Field label="N. drop" type="number" value={v.dropCount} onChange={val => set('dropCount', val)} />
        <Field label="Riduzione" type="number" value={v.dropPercent} onChange={val => set('dropPercent', val)} suffix="%" />
      </div>
    );
  }
  if (mode === 'restpause') {
    const v = ex.restPause || {};
    const set = (k, val) => onChange({ ...ex, restPause: { ...v, [k]: val } });
    return (
      <div className="grid grid-cols-3 gap-2 mb-2">
        <Field label="Rip. iniziali" type="number" value={v.initialReps} onChange={val => set('initialReps', val)} />
        <Field label="Recupero breve" type="number" value={v.shortRest} onChange={val => set('shortRest', val)} suffix="s" />
        <Field label="Mini serie" type="number" value={v.miniSets} onChange={val => set('miniSets', val)} />
      </div>
    );
  }
  if (mode === 'cluster') {
    const v = ex.cluster || {};
    const set = (k, val) => onChange({ ...ex, cluster: { ...v, [k]: val } });
    return (
      <div className="grid grid-cols-3 gap-2 mb-2">
        <Field label="Ripetizioni" type="number" value={v.reps} onChange={val => set('reps', val)} />
        <Field label="Micro recupero" type="number" value={v.microRest} onChange={val => set('microRest', val)} suffix="s" />
        <Field label="N. cluster" type="number" value={v.clusters} onChange={val => set('clusters', val)} />
      </div>
    );
  }
  if (mode === 'isometric') {
    return (
      <div className="grid grid-cols-3 gap-2 mb-2">
        <Field label="Tempo mantenimento" type="number" value={ex.holdTime} onChange={val => onChange({ ...ex, holdTime: val })} suffix="s" />
        <Field label="Serie" value={ex.sets} onChange={val => onChange({ ...ex, sets: val })} />
        <Field label="Recupero" value={ex.rest} onChange={val => onChange({ ...ex, rest: val })} suffix="s" />
      </div>
    );
  }
  return null;
}

// ---------- EDITOR SINGOLO ESERCIZIO ----------
const ExerciseEntryEditor = memo(function ExerciseEntryEditor({ ex, mode, index, onChange, onRemove, onPickFromLibrary, removable }) {
  const [showMore, setShowMore] = useState(false);
  const set = (patch) => onChange({ ...ex, ...patch });

  const handleImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 600, 0.7);
      set({ image: dataUrl });
    } catch (err) {
      console.error('Errore immagine esercizio:', err);
    } finally {
      e.target.value = '';
    }
  };

  const showBasicSetsReps = !['dropset', 'restpause', 'cluster', 'isometric'].includes(mode);

  return (
    <div className="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] font-bold text-red-500 uppercase tracking-wider">Esercizio {index + 1}</div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onPickFromLibrary(index)} className="px-2 py-1 rounded-md bg-red-500/10 border border-red-500/30 text-red-400 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
            <Search className="w-3 h-3" /> Libreria
          </button>
          {removable && (
            <button type="button" onClick={() => onRemove(index)} className="p-1 text-zinc-500 hover:text-red-400"><X className="w-3.5 h-3.5" /></button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Field label="Nome esercizio" value={ex.name} onChange={v => set({ name: v })} placeholder="es. Panca piana" />

        {showBasicSetsReps && (
          <div className="grid grid-cols-3 gap-2">
            <Field label="Serie" value={ex.sets} onChange={v => set({ sets: v })} placeholder="4" />
            <Field label="Rip." value={ex.reps} onChange={v => set({ reps: v })} placeholder="8-10" />
            <Field label="Peso" value={ex.weight} onChange={v => set({ weight: v })} placeholder="kg" />
          </div>
        )}

        <SpecialExerciseFields mode={mode} ex={ex} onChange={onChange} />

        <div className="grid grid-cols-3 gap-2">
          <Field label="Recupero" value={ex.rest} onChange={v => set({ rest: v })} placeholder="90s" />
          <Field label="RPE" value={ex.rpe} onChange={v => set({ rpe: v })} placeholder="8" />
          <Field label="RIR" value={ex.rir} onChange={v => set({ rir: v })} placeholder="2" />
        </div>

        <button type="button" onClick={() => setShowMore(s => !s)} className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1">
          {showMore ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />} Dettagli avanzati
        </button>

        {showMore && (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Tempo (es. 3-1-1-0)" value={ex.tempo} onChange={v => set({ tempo: v })} />
              <Field label="Velocità esecuzione" value={ex.velocity} onChange={v => set({ velocity: v })} placeholder="es. esplosiva" />
            </div>
            <div className="flex items-center gap-2 bg-zinc-900/60 rounded-lg px-3 py-2">
              <button type="button" onClick={() => set({ toFailure: !ex.toFailure })} className={`relative w-9 h-5 rounded-full transition ${ex.toFailure ? 'bg-red-500' : 'bg-zinc-700'}`}>
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition ${ex.toFailure ? 'left-4' : 'left-0.5'}`} />
              </button>
              <span className="text-xs text-zinc-300">Cedimento muscolare</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold mb-1 block">Muscolo principale</label>
                <select value={ex.muscle} onChange={e => set({ muscle: e.target.value })} className="w-full bg-black/40 border border-zinc-700/60 rounded-lg px-2.5 py-2 text-sm text-white focus:border-red-500 focus:outline-none">
                  <option value="">—</option>
                  {Object.entries(MUSCLE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
              <Field label="Video URL" value={ex.videoUrl} onChange={v => set({ videoUrl: v })} placeholder="https://..." />
            </div>
            <div>
              <label className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold mb-1 block">Muscoli secondari</label>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(MUSCLE_LABELS).map(([k, l]) => {
                  const active = (ex.musclesSecondary || []).includes(k);
                  return (
                    <button key={k} type="button"
                      onClick={() => set({ musclesSecondary: active ? ex.musclesSecondary.filter(m => m !== k) : [...(ex.musclesSecondary || []), k] })}
                      className={`px-2 py-1 rounded-full text-[10px] font-bold border ${active ? 'bg-red-500 border-red-500 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-400'}`}
                    >{l}</button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold mb-1 block flex items-center gap-1"><Zap className="w-3 h-3 text-amber-400" /> Tecniche di intensità</label>
              <IntensityChips selected={ex.intensityTechniques || []} onChange={v => set({ intensityTechniques: v })} />
            </div>
            <div>
              <label className="text-[9px] uppercase tracking-wider text-zinc-500 font-bold mb-1 block">Immagine dimostrativa</label>
              <div className="flex items-center gap-2">
                {ex.image && <img src={ex.image} alt="" className="w-12 h-12 rounded-lg object-cover border border-zinc-700" />}
                <label className="px-3 py-2 rounded-lg border border-dashed border-zinc-700 text-zinc-400 text-xs cursor-pointer flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" /> {ex.image ? 'Cambia' : 'Carica'}
                  <input type="file" accept="image/*" onChange={handleImage} className="hidden" />
                </label>
              </div>
            </div>
            <Field label="Note coach" value={ex.notes} onChange={v => set({ notes: v })} textarea placeholder="Tecnica, indicazioni per l'atleta..." />
          </div>
        )}
      </div>
    </div>
  );
});

// ---------- BLOCCO (drag handle + azioni + config + esercizi) ----------
const SortableBlock = memo(function SortableBlock(props) {
  const { block } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
  return <div ref={setNodeRef} style={style}><BlockEditor {...props} dragHandleProps={{ ...attributes, ...listeners }} /></div>;
});

function BlockEditor({ block, index, total, onChange, onDuplicate, onCopy, onPaste, onDelete, onMoveUp, onMoveDown, onOpenPicker, clipboardAvailable, dragHandleProps }) {
  const meta = MODES_BY_ID[block.mode] || MODES_BY_ID.classic;
  const Icon = meta.icon;
  const canAddExercise = meta.maxEx === null && block.exercises.length < 50;
  const canRemoveExercise = block.exercises.length > (meta.minEx || 1);

  const updateExercise = (i, next) => {
    onChange({ ...block, exercises: block.exercises.map((e, j) => j === i ? next : e) });
  };
  const removeExercise = (i) => {
    onChange({ ...block, exercises: block.exercises.filter((_, j) => j !== i) });
  };
  const addExercise = () => {
    onChange({ ...block, exercises: [...block.exercises, createExerciseEntry()] });
  };

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 mb-3">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <button type="button" {...dragHandleProps} className="p-1 text-zinc-600 cursor-grab active:cursor-grabbing shrink-0" aria-label="Trascina per riordinare">
            <GripVertical className="w-4 h-4" />
          </button>
          <div className="w-7 h-7 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-center shrink-0">
            <Icon className="w-3.5 h-3.5 text-red-500" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{meta.label}</div>
            {describeBlockConfig(block) && <div className="text-[10px] text-zinc-500 truncate">{describeBlockConfig(block)}</div>}
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button type="button" onClick={() => onMoveUp(index)} disabled={index === 0} className="p-1 text-zinc-500 hover:text-white disabled:opacity-20"><ChevronUp className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => onMoveDown(index)} disabled={index === total - 1} className="p-1 text-zinc-500 hover:text-white disabled:opacity-20"><ChevronDown className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => onDuplicate(index)} title="Duplica blocco" className="p-1 text-zinc-500 hover:text-white"><Copy className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => onCopy(index)} title="Copia blocco" className="p-1 text-zinc-500 hover:text-white"><Clipboard className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => onDelete(index)} title="Elimina blocco" className="p-1 text-zinc-500 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      <BlockConfigFields mode={block.mode} config={block.config} onChange={cfg => onChange({ ...block, config: cfg })} />
      <AutoSetsPreview mode={block.mode} config={block.config} />

      <div className="space-y-2">
        {block.exercises.map((ex, i) => (
          <ExerciseEntryEditor
            key={ex.id}
            ex={ex}
            mode={block.mode}
            index={i}
            onChange={next => updateExercise(i, next)}
            onRemove={removeExercise}
            onPickFromLibrary={(exIndex) => onOpenPicker(index, exIndex)}
            removable={canRemoveExercise}
          />
        ))}
      </div>

      {canAddExercise && (
        <button type="button" onClick={addExercise} className="w-full mt-2 py-2 rounded-lg border border-dashed border-zinc-700 text-zinc-400 text-xs flex items-center justify-center gap-1.5">
          <Plus className="w-3.5 h-3.5" /> Aggiungi esercizio al blocco
        </button>
      )}
      {onPaste && clipboardAvailable && (
        <button type="button" onClick={() => onPaste(index)} className="w-full mt-2 py-1.5 rounded-lg border border-dashed border-amber-500/40 text-amber-400 text-[11px] flex items-center justify-center gap-1.5">
          <Clipboard className="w-3 h-3" /> Incolla blocco copiato qui sotto
        </button>
      )}
    </div>
  );
}

// ---------- SELETTORE MODALITÀ ----------
function ModePickerModal({ onPick, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col">
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
          <h3 className="font-bold text-white">Scegli modalità</h3>
          <button onClick={onClose} className="p-1 text-zinc-400"><X className="w-5 h-5" /></button>
        </div>
        <div className="overflow-y-auto p-3 grid grid-cols-2 gap-2">
          {WORKOUT_MODES.map(m => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onPick(m.id)}
                className="text-left bg-zinc-950 border border-zinc-800 hover:border-red-500/50 rounded-xl p-3 transition"
              >
                <div className="w-8 h-8 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-center mb-2">
                  <Icon className="w-4 h-4 text-red-500" />
                </div>
                <div className="text-xs font-bold text-white">{m.label}</div>
                <div className="text-[10px] text-zinc-500 mt-0.5">{m.hint}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------- FORM PRINCIPALE ----------
function WorkoutBuilderInner({ workout, exerciseLibrary, onSave, onCancel, onOpenLibrary, onSaveAsTemplate, onOpenTemplates }) {
  const [name, setName] = useState(workout?.name || '');
  const [description, setDescription] = useState(workout?.description || '');
  const [frequency, setFrequency] = useState(workout?.frequency || 3);
  const [validityDays, setValidityDays] = useState(workout?.validityDays || 45);
  const [blocks, setBlocks] = useState(() => normalizeToBlocks(workout?.exercises || []));
  const [modePickerOpen, setModePickerOpen] = useState(false);
  const [pickerTarget, setPickerTarget] = useState(null); // { blockIndex, exIndex }
  const [clipboard, setClipboard] = useState(null);
  const [errors, setErrors] = useState([]);
  // Il ref blocca sincronamente il doppio tap su "Salva" (uno state aggiornato in modo asincrono
  // non basta a fermare un secondo tap arrivato prima del re-render, ed è quello che creerebbe due
  // upsert distinti/una scheda duplicata); lo state pilota il feedback visivo (pulsante
  // disabilitato + etichetta), altrimenti il secondo tap sembra "non fare nulla".
  const submittingRef = useRef(false);
  const submittingTemplateRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  // Protezione da chiusura/refresh accidentale della scheda: come in WorkoutSession
  // (AthleteView.jsx), senza questo un refresh o un cambio app durante la costruzione perderebbe
  // in silenzio le modifiche non salvate. "blocks.length > 0" da solo sarebbe sbagliato in
  // entrambe le direzioni: una scheda ESISTENTE parte già con blocks.length > 0 (avviserebbe anche
  // aprendo e chiudendo senza aver toccato nulla), mentre una scheda NUOVA con nome/descrizione già
  // scritti ma zero blocchi non darebbe alcun avviso perdendo comunque quei dati. Confrontiamo
  // invece lo stato attuale con l'istantanea catturata al primo render.
  // Le immagini esercizio (data-URL base64, potenzialmente decine di KB l'una) non vanno mai
  // ri-serializzate per intero solo per un controllo di "sporco": basta una proxy economica
  // (la lunghezza) che distingua comunque "immagine aggiunta/rimossa/cambiata".
  const snapshotForDirtyCheck = () => ({
    name, description, frequency, validityDays,
    blocks: blocks.map(b => ({ ...b, exercises: b.exercises.map(e => ({ ...e, image: e.image ? e.image.length : 0 })) })),
  });
  const initialSnapshotRef = useRef(null);
  if (initialSnapshotRef.current === null) {
    initialSnapshotRef.current = JSON.stringify(snapshotForDirtyCheck());
  }
  const isDirty = JSON.stringify(snapshotForDirtyCheck()) !== initialSnapshotRef.current;
  const dirtyRef = useRef(isDirty);
  useEffect(() => { dirtyRef.current = isDirty; });
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (dirtyRef.current) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Riferimento sempre aggiornato a "blocks" per gli handler stabili (useCallback con dipendenze
  // vuote) che devono leggere lo stato più recente senza richiedere "blocks" tra le dipendenze:
  // altrimenti cambierebbero identità a ogni modifica, ad ogni tasto premuto, vanificando il
  // React.memo di SortableBlock/ExerciseEntryEditor su TUTTI i blocchi, non solo su quello toccato.
  const blocksRef = useRef(blocks);
  useEffect(() => { blocksRef.current = blocks; });

  const updateBlock = useCallback((next) => {
    setBlocks(bs => bs.map(b => b.id === next.id ? next : b));
  }, []);

  const addBlock = (mode) => {
    setBlocks(bs => [...bs, createBlock(mode)]);
    setModePickerOpen(false);
  };
  const duplicateBlock = useCallback((i) => {
    setBlocks(bs => {
      const src = bs[i];
      const copy = { ...src, id: uid(), exercises: src.exercises.map(e => ({ ...e, id: uid() })) };
      const next = [...bs]; next.splice(i + 1, 0, copy); return next;
    });
  }, []);
  const copyBlock = useCallback((i) => setClipboard(blocksRef.current[i]), []);
  const pasteBlockAfter = useCallback((i) => {
    if (!clipboard) return;
    const copy = { ...clipboard, id: uid(), exercises: clipboard.exercises.map(e => ({ ...e, id: uid() })) };
    setBlocks(bs => { const next = [...bs]; next.splice(i + 1, 0, copy); return next; });
  }, [clipboard]);
  const deleteBlock = useCallback((i) => {
    try {
      if (!confirm('Eliminare questo blocco?')) return;
      setBlocks(bs => bs.filter((_, j) => j !== i));
    } catch (err) { console.error('Errore eliminazione blocco:', err); }
  }, []);
  const moveBlock = useCallback((i, dir) => {
    setBlocks(bs => {
      const j = i + dir;
      if (j < 0 || j >= bs.length) return bs;
      return arrayMove(bs, i, j);
    });
  }, []);
  // "moveBlock" prende già una direzione fissa per pulsante: la si applica una sola volta qui
  // (non dentro la .map() dei blocchi) così onMoveUp/onMoveDown restano lo stesso riferimento
  // di funzione per ogni blocco, invece di una wrapper ricreata ad ogni render.
  const moveBlockUp = useCallback((i) => moveBlock(i, -1), [moveBlock]);
  const moveBlockDown = useCallback((i) => moveBlock(i, 1), [moveBlock]);

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBlocks(bs => {
      const oldIndex = bs.findIndex(b => b.id === active.id);
      const newIndex = bs.findIndex(b => b.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return bs;
      return arrayMove(bs, oldIndex, newIndex);
    });
  };

  const openPicker = useCallback((blockIndex, exIndex) => setPickerTarget({ blockIndex, exIndex }), []);
  const pickFromLibrary = (libEx) => {
    if (!pickerTarget) return;
    const { blockIndex, exIndex } = pickerTarget;
    setBlocks(bs => bs.map((b, i) => i !== blockIndex ? b : {
      ...b,
      exercises: b.exercises.map((e, j) => j !== exIndex ? e : {
        ...e,
        name: libEx.name,
        libRef: libEx.id,
        videoUrl: libEx.videoUrl || e.videoUrl,
        notes: libEx.technique || e.notes,
        muscle: libEx.muscle || e.muscle,
      }),
    }));
    setPickerTarget(null);
  };

  const buildPayload = () => {
    const cleaned = cleanBlocks(blocks);
    const now = Date.now();
    const createdAt = workout?.createdAt || now;
    const expiresAt = createdAt + (validityDays * 24 * 60 * 60 * 1000);
    return { id: workout?.id, name, description, validityDays, frequency, createdAt, expiresAt, exercises: cleaned, updatedAt: now };
  };

  const submit = async () => {
    if (submittingRef.current) return;
    try {
      const cleaned = cleanBlocks(blocks);
      const validationErrors = validateWorkout(name, cleaned);
      if (validationErrors.length > 0) { setErrors(validationErrors); return; }
      setErrors([]);
      submittingRef.current = true;
      setIsSaving(true);
      await onSave(buildPayload());
    } catch (err) {
      console.error('Errore salvataggio scheda:', err);
      setErrors(['Errore imprevisto durante il salvataggio. Riprova.']);
    } finally {
      submittingRef.current = false;
      setIsSaving(false);
    }
  };

  const submitAsTemplate = async () => {
    if (submittingTemplateRef.current) return;
    try {
      if (!name.trim()) { setErrors(['Il nome scheda è obbligatorio per salvare un modello.']); return; }
      const cleaned = cleanBlocks(blocks);
      const validationErrors = validateWorkout(name, cleaned);
      if (validationErrors.length > 0) { setErrors(validationErrors); return; }
      setErrors([]);
      submittingTemplateRef.current = true;
      setIsSavingTemplate(true);
      // Questa vista non cambia dopo il salvataggio (a differenza di "Salva scheda"): il guard va
      // rilasciato esplicitamente a fine chiamata, non lasciato al possibile smontaggio del componente.
      await onSaveAsTemplate({ name, description, validityDays, exercises: cleaned });
    } catch (err) {
      console.error('Errore salvataggio modello:', err);
      setErrors(['Errore imprevisto durante il salvataggio del modello. Riprova.']);
    } finally {
      submittingTemplateRef.current = false;
      setIsSavingTemplate(false);
    }
  };

  return (
    <div className="pb-32">
      <h1 style={{ fontFamily: styles.fontHeading, fontSize: '36px', lineHeight: 1 }} className="mb-1 text-white">
        {workout ? 'Modifica scheda' : 'Crea Scheda'}
      </h1>
      <p className="text-zinc-500 text-xs mb-4">Costruttore professionale: 17 modalità, tecniche di intensità, blocchi riordinabili.</p>

      {errors.length > 0 && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 mb-4">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
            <div className="flex-1 text-xs text-red-300 space-y-0.5">
              {errors.map((e, i) => <div key={i}>{e}</div>)}
            </div>
            <button onClick={() => setErrors([])} className="text-red-400"><X className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      <div className="space-y-3 mb-5">
        <Field label="Nome scheda *" value={name} onChange={setName} placeholder="es. Petto e tricipiti" />
        <Field label="Descrizione" value={description} onChange={setDescription} textarea placeholder="Obiettivi, durata, riscaldamento..." />
        <div>
          <label className="text-[10px] uppercase tracking-[0.15em] text-white font-bold mb-1.5 block">Validità della scheda</label>
          <div className="grid grid-cols-4 gap-1.5">
            {[30, 45, 60, 90].map(d => (
              <button key={d} type="button" onClick={() => setValidityDays(d)} className={`py-2.5 rounded-lg text-xs font-bold transition ${validityDays === d ? 'bg-red-500 text-white shadow-lg shadow-red-500/30' : 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'}`}>{d} giorni</button>
            ))}
          </div>
          <label className="text-[10px] uppercase tracking-[0.15em] text-white font-bold mb-1.5 block mt-4">Frequenza settimanale</label>
          <div className="grid grid-cols-7 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map(n => (
              <button key={n} type="button" onClick={() => setFrequency(n)} className={`py-2.5 rounded-lg text-xs font-bold transition ${frequency === n ? 'bg-red-500 text-white shadow-lg shadow-red-500/30' : 'bg-zinc-800/60 text-zinc-400 hover:bg-zinc-800'}`}>{n}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between mb-3">
        <div className="text-xs uppercase tracking-wider text-red-500 flex items-center gap-1.5 font-bold">
          <Dumbbell className="w-3 h-3" /> Blocchi allenamento
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { if (!isDirty || window.confirm('Aprire i modelli uscirà dal costruttore: le modifiche non salvate a questa scheda andranno perse. Continuare?')) onOpenTemplates(); }} className="text-[10px] uppercase tracking-wider text-amber-400 font-bold flex items-center gap-1 hover:text-amber-300">
            <Layers className="w-3 h-3" /> Modelli
          </button>
          <button type="button" onClick={() => { if (!isDirty || window.confirm('Aprire la libreria uscirà dal costruttore: le modifiche non salvate a questa scheda andranno perse. Continuare?')) onOpenLibrary(); }} className="text-[10px] uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1 hover:text-red-500">
            <Settings className="w-3 h-3" /> Libreria
          </button>
        </div>
      </div>

      {blocks.length === 0 && (
        <div className="text-center py-10 border border-dashed border-zinc-800 rounded-2xl mb-3">
          <Dumbbell className="w-8 h-8 text-zinc-700 mx-auto mb-2" />
          <div className="text-zinc-500 text-sm">Nessun blocco ancora</div>
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={blocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
          {blocks.map((block, i) => (
            <SortableBlock
              key={block.id}
              block={block}
              index={i}
              total={blocks.length}
              onChange={updateBlock}
              onDuplicate={duplicateBlock}
              onCopy={copyBlock}
              onPaste={pasteBlockAfter}
              onDelete={deleteBlock}
              onMoveUp={moveBlockUp}
              onMoveDown={moveBlockDown}
              onOpenPicker={openPicker}
              clipboardAvailable={!!clipboard}
            />
          ))}
        </SortableContext>
      </DndContext>

      <button type="button" onClick={() => setModePickerOpen(true)} className="w-full py-3 rounded-xl border border-dashed border-red-500/40 text-red-400 text-sm font-bold flex items-center justify-center gap-2">
        <Plus className="w-4 h-4" /> Aggiungi blocco / modalità
      </button>

      <div className="fixed bottom-0 left-0 right-0 z-20 bg-zinc-950/95 backdrop-blur-xl border-t border-zinc-800 px-4 py-3">
        <div className="max-w-3xl mx-auto flex gap-2">
          <button type="button" onClick={() => { if (!isDirty || window.confirm('Uscire senza salvare? Le modifiche a questa scheda andranno perse.')) onCancel(); }} className="flex-1 py-3 rounded-xl border border-zinc-800 text-zinc-300 font-semibold">Annulla</button>
          <button type="button" onClick={submitAsTemplate} disabled={isSavingTemplate} className="px-3 py-3 rounded-xl border border-amber-500/50 text-amber-400 font-bold flex items-center justify-center gap-1 text-xs disabled:opacity-50">
            <Layers className="w-3.5 h-3.5" /> {isSavingTemplate ? 'Salvataggio...' : 'Modello'}
          </button>
          <button type="button" onClick={submit} disabled={isSaving} className="flex-[2] py-3 rounded-xl bg-red-500 text-white font-bold flex items-center justify-center gap-2 shadow-lg shadow-red-500/30 disabled:opacity-50">
            <Save className="w-4 h-4" /> {isSaving ? 'Salvataggio...' : 'Salva scheda'}
          </button>
        </div>
      </div>

      {modePickerOpen && <ModePickerModal onPick={addBlock} onClose={() => setModePickerOpen(false)} />}
      {pickerTarget && (
        <ExercisePicker exercises={exerciseLibrary} onPick={pickFromLibrary} onClose={() => setPickerTarget(null)} />
      )}
    </div>
  );
}

export default function WorkoutBuilderForm(props) {
  const [recoverKey, setRecoverKey] = useState(0);
  return (
    <BuilderErrorBoundary key={recoverKey} onRecover={() => setRecoverKey(k => k + 1)}>
      <WorkoutBuilderInner {...props} />
    </BuilderErrorBoundary>
  );
}
