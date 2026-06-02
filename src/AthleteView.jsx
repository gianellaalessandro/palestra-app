import React, { useContext, useState, useEffect } from 'react';
import { UserContext } from './AuthGate.jsx';
import { supabase } from './supabase.js';
import DietTracker from './DietTracker.jsx';

// ---------- GRAFICO DONUT (composizione corporea) ----------
function DonutChart({ fat }) {
  const f = Number(fat) || 0;
  const l = Math.max(0, Math.round((100 - f) * 10) / 10);
  const size = 180;
  const stroke = 26;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const fatLen = (f / 100) * circ;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke="#27272a" strokeWidth={stroke} />
          <circle
            cx={cx} cy={cy} r={r} fill="none" stroke="#ef4444" strokeWidth={stroke}
            strokeDasharray={`${fatLen} ${circ - fatLen}`} strokeLinecap="round"
          />
        </svg>
        <div style={{
          position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
        }}>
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

// ---------- GRAFICO ANDAMENTO PESO (linea SVG con area) ----------
function WeightChart({ rows }) {
  const data = [...rows].reverse().filter(r => r.weight !== null && r.weight !== undefined && r.weight !== '');
  if (data.length < 2) return null;

  const w = 300, h = 120, pad = 12;
  const weights = data.map(r => Number(r.weight));
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const range = max - min || 1;

  const points = data.map((r, i) => {
    const x = pad + (i / (data.length - 1)) * (w - 2 * pad);
    const y = pad + (1 - (Number(r.weight) - min) / range) * (h - 2 * pad);
    return { x, y };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${h} L ${points[0].x} ${h} Z`;

  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px', marginBottom: '16px' }}>
      <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>
        ANDAMENTO PESO
      </div>
      <svg width="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ display: 'block' }}>
        <defs>
          <linearGradient id="weightGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ef4444" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#weightGrad)" />
        <path d={linePath} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r="3.5" fill="#ef4444" />
        ))}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '8px', fontSize: '11px', color: '#71717a' }}>
        <span>{weights[0]} kg</span>
        <span>{weights[weights.length - 1]} kg</span>
      </div>
    </div>
  );
}

// ---------- CIRCONFERENZE COME PROGRESSO ----------
function CircProgress({ items }) {
  if (!items || items.length === 0) return null;

  return (
    <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px', marginBottom: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '14px' }}>
        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', fontWeight: 'bold' }}>
          CIRCONFERENZE
        </div>
        <div style={{ fontSize: '10px', color: '#52525b' }}>vs misura precedente</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {items.map((c, i) => {
          const hasPrev = c.diff !== null;
          const isGood = hasPrev && c.diff !== 0 && (
            (c.goodDirection === 'down' && c.diff < 0) ||
            (c.goodDirection === 'up' && c.diff > 0)
          );
          let arrow = '0 cm';
          if (hasPrev && c.diff > 0) arrow = `+${c.diff} cm`;
          else if (hasPrev && c.diff < 0) arrow = `${c.diff} cm`;
          else if (!hasPrev) arrow = '—';

          const isSame = hasPrev && c.diff === 0;
          let pillColor = '#ef4444';
          let pillBg = 'rgba(239,68,68,0.12)';
          if (isGood) { pillColor = '#22c55e'; pillBg = 'rgba(34,197,94,0.12)'; }
          else if (isSame || !hasPrev) { pillColor = '#52525b'; pillBg = 'rgba(0,0,0,0.4)'; }

          return (
            <div key={i} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0',
              borderBottom: i < items.length - 1 ? '1px solid #27272a' : 'none',
            }}>
              <span style={{ fontSize: '13px', color: '#d4d4d8' }}>{c.label}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontSize: '15px', fontWeight: 'bold' }}>{c.value} cm</span>
                <span style={{
                  fontSize: '12px', fontWeight: 'bold', color: pillColor, background: pillBg,
                  padding: '3px 8px', borderRadius: '6px', minWidth: '54px', textAlign: 'center',
                }}>
                  {arrow}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- SCHERMATA PROGRESSI ATLETA ----------
function ProgressView({ athleteId, onClose }) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);

  useEffect(() => {
    const load = async () => {
      if (!athleteId) { setLoading(false); return; }
      const { data, error } = await supabase
        .from('measurements')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('date', { ascending: false });
      if (error) { console.error('Errore caricamento misurazioni:', error); }
      setRows(data || []);
      setLoading(false);
    };
    load();
  }, [athleteId]);

  const latest = rows[0];
  const previous = rows[1];

  const fmt = (v, unit) => (v === null || v === undefined || v === '' ? '—' : `${v}${unit || ''}`);
  const fmtDate = (d) => {
    if (!d) return '';
    try {
      return new Date(d).toLocaleDateString('it-IT', { day: '2-digit', month: 'long', year: 'numeric' });
    } catch { return d; }
  };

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

  const circonferenze = latest ? circDefs
    .filter(d => latest[d.field] !== null && latest[d.field] !== undefined && latest[d.field] !== '')
    .map(d => {
      const cur = Number(latest[d.field]);
      let diff = null;
      if (previous && previous[d.field] !== null && previous[d.field] !== undefined && previous[d.field] !== '') {
        diff = Math.round((cur - Number(previous[d.field])) * 10) / 10;
      }
      return { label: d.label, value: cur, diff, goodDirection: d.goodDirection };
    }) : [];

  const hasFat = latest && latest.fat_mass !== null && latest.fat_mass !== undefined && latest.fat_mass !== '';

  return (
    <div style={{
      position: 'fixed', inset: 0, background: '#09090b', color: 'white',
      fontFamily: 'Manrope, sans-serif', zIndex: 50, overflowY: 'auto', paddingBottom: '60px',
    }}>
      <div style={{ padding: '20px' }}>
        <button onClick={onClose} style={{
          background: 'none', border: 'none', color: '#a1a1aa', fontSize: '14px',
          display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', marginBottom: '16px', padding: 0,
        }}>
          ← Indietro
        </button>

        <h1 style={{
          fontFamily: 'Bebas Neue, sans-serif', fontSize: '40px', lineHeight: 1, margin: '0 0 4px',
        }}>
          I MIEI PROGRESSI
        </h1>
        <p style={{ fontSize: '12px', color: '#71717a', margin: '0 0 24px' }}>
          {latest ? `Ultima misurazione: ${fmtDate(latest.date || latest.created_at)}` : 'Le tue misurazioni'}
        </p>

        {loading && (
          <div style={{ textAlign: 'center', padding: '40px', color: '#71717a', fontSize: '13px' }}>
            Caricamento…
          </div>
        )}

        {!loading && rows.length === 0 && (
          <div style={{
            textAlign: 'center', padding: '48px 20px', border: '1px dashed #27272a', borderRadius: '16px',
          }}>
            <div style={{ fontSize: '36px', marginBottom: '12px' }}>📊</div>
            <div style={{ fontSize: '14px', color: '#a1a1aa' }}>Nessuna misurazione ancora</div>
            <div style={{ fontSize: '12px', color: '#52525b', marginTop: '4px' }}>
              Il tuo coach inserirà le tue misurazioni
            </div>
          </div>
        )}

        {!loading && latest && (
          <>
            {hasFat && (
              <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '20px', marginBottom: '16px' }}>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '8px', fontWeight: 'bold' }}>
                  COMPOSIZIONE CORPOREA
                </div>
                <DonutChart fat={latest.fat_mass} />
              </div>
            )}

            <WeightChart rows={rows} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '24px' }}>
              {bigCards.map((c, i) => (
                <div key={i} style={{
                  background: '#18181b', border: '1px solid #27272a', borderRadius: '14px', padding: '16px',
                }}>
                  <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: '#71717a', marginBottom: '6px' }}>
                    {c.label}
                  </div>
                  <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '32px', lineHeight: 1 }}>
                    {c.value}
                  </div>
                </div>
              ))}
            </div>

            <CircProgress items={circonferenze} />

            {rows.length > 1 && (
              <div>
                <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>
                  STORICO
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {rows.map((r, i) => (
                    <div key={r.id || i} style={{
                      background: '#18181b', border: '1px solid #27272a', borderRadius: '12px', padding: '14px 16px',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}>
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

export default function AthleteView() {
  const { profile, session } = useContext(UserContext);
  const [openSection, setOpenSection] = useState(null);

  const firstName = profile?.name || 'Atleta';
  const surname = profile?.surname || '';  
  const email = session?.user?.email || '';
  const athleteId = session?.user?.id;

  const sections = [
    { icon: '💪', title: 'I MIEI ALLENAMENTI', description: 'Le tue schede personalizzate', color: '#ef4444', coming: true },
    { icon: '🍎', title: 'LA MIA DIETA', description: 'Conta calorie e macro', color: '#10b981', coming: false, key: 'diet' },
    { icon: '📊', title: 'I MIEI PROGRESSI', description: 'Misurazioni e foto', color: '#3b82f6', coming: false, key: 'progress' },
    { icon: '❤️', title: 'CHECK-IN', description: 'Come stai oggi?', color: '#f59e0b', coming: true },
    { icon: '💬', title: 'MESSAGGI COACH', description: 'Scrivi al tuo coach', color: '#8b5cf6', coming: true },
  ];

  return (
    <div style={{
      minHeight: '100vh',
      background: '#09090b',
      color: 'white',
      fontFamily: 'Manrope, sans-serif',
      paddingBottom: '100px',
    }}>
      {openSection === 'diet' && (
        <DietTracker userId={session?.user?.id} onClose={() => setOpenSection(null)} />
      )}
      {openSection === 'progress' && (
        <ProgressView athleteId={athleteId} onClose={() => setOpenSection(null)} />
      )}
      <div style={{
        padding: '24px 20px 16px',
        background: 'linear-gradient(180deg, rgba(239,68,68,0.15) 0%, transparent 100%)',
        borderBottom: '1px solid rgba(255,255,255,0.05)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
          <div>
            <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.25em', color: '#ef4444', fontWeight: 'bold', marginBottom: '4px' }}>
              Preparatore
            </div>
            <div style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '22px', lineHeight: 0.9, letterSpacing: '0.04em' }}>
              ALESSANDRO GIANELLA
            </div>
          </div>
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '50%',
            background: 'linear-gradient(135deg, #ef4444, #b91c1c)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 'bold',
            fontSize: '18px',
            boxShadow: '0 4px 12px rgba(239,68,68,0.3)',
          }}>
            {firstName.charAt(0).toUpperCase()}
          </div>
        </div>

        <div style={{ marginTop: '24px' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#a1a1aa', marginBottom: '6px' }}>
            CIAO
          </div>
          <h1 style={{
            fontFamily: 'Bebas Neue, sans-serif',
            fontSize: '52px',
            lineHeight: 0.9,
            letterSpacing: '0.02em',
            margin: 0,
            background: 'linear-gradient(180deg, #ffffff 0%, #a1a1aa 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
          }}>
            {firstName.toUpperCase()}<br />{surname.toUpperCase()}
          </h1>
        </div>
      </div>

      <div style={{ padding: '24px 20px' }}>
        <div style={{
          background: 'linear-gradient(135deg, rgba(239,68,68,0.15) 0%, rgba(239,68,68,0.05) 100%)',
          border: '1px solid rgba(239,68,68,0.3)',
          borderRadius: '16px',
          padding: '20px',
          marginBottom: '24px',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ fontSize: '32px', lineHeight: 1 }}>🐻</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>
                Benvenuto in PalestraApp!
              </div>
              <div style={{ fontSize: '12px', color: '#d4d4d8', lineHeight: 1.5 }}>
                Sei collegato come atleta del coach Alessandro. Le funzionalità sono in fase di attivazione.
              </div>
            </div>
          </div>
        </div>

        <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>
          AREA PERSONALE
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {sections.map((s, i) => (
            <div
              key={i}
              onClick={() => { if (!s.coming && s.key) setOpenSection(s.key); }}
              style={{
                background: '#18181b',
                border: '1px solid #27272a',
                borderRadius: '14px',
                padding: '16px',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                opacity: s.coming ? 0.7 : 1,
                cursor: s.coming ? 'default' : 'pointer',
                position: 'relative',
                transition: 'all 0.2s',
              }}
            >
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: s.color + '20',
                border: '1px solid ' + s.color + '40',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '22px',
                flexShrink: 0,
              }}>
                {s.icon}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '13px', fontWeight: 'bold', letterSpacing: '0.05em', marginBottom: '2px' }}>
                  {s.title}
                </div>
                <div style={{ fontSize: '11px', color: '#a1a1aa' }}>
                  {s.description}
                </div>
              </div>
              {s.coming ? (
                <div style={{
                  fontSize: '9px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: '#71717a',
                  background: '#27272a',
                  padding: '4px 8px',
                  borderRadius: '6px',
                  fontWeight: 'bold',
                  whiteSpace: 'nowrap',
                }}>
                  IN ARRIVO
                </div>
              ) : (
                <div style={{ fontSize: '20px', color: '#52525b' }}>›</div>
              )}
            </div>
          ))}
        </div>

        <div style={{ marginTop: '32px' }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.2em', color: '#71717a', marginBottom: '12px', fontWeight: 'bold' }}>
            ACCOUNT
          </div>
          <div style={{
            background: '#18181b',
            border: '1px solid #27272a',
            borderRadius: '14px',
            padding: '16px',
          }}>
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

        <div style={{ textAlign: 'center', marginTop: '32px', fontSize: '10px', color: '#52525b', letterSpacing: '0.1em' }}>
          PALESTRAAPP · v1.0
        </div>
      </div>
    </div>
  );
}
