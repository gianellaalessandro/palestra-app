import React, { useContext, useState } from 'react';
import { UserContext } from './AuthGate.jsx';
import DietTracker from './DietTracker.jsx';

export default function AthleteView() {
  const { profile, session } = useContext(UserContext);
  const [openSection, setOpenSection] = useState(null);

  const firstName = profile?.name || 'Atleta';
  const surname = profile?.surname || '';  
  const email = session?.user?.email || '';

  const sections = [
    { icon: '💪', title: 'I MIEI ALLENAMENTI', description: 'Le tue schede personalizzate', color: '#ef4444', coming: true },
    { icon: '🍎', title: 'LA MIA DIETA', description: 'Conta calorie e macro', color: '#10b981', coming: false, key: 'diet' },
    { icon: '📊', title: 'I MIEI PROGRESSI', description: 'Misurazioni e foto', color: '#3b82f6', coming: true },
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
      {/* Header */}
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

      {/* Main content */}
      <div style={{ padding: '24px 20px' }}>
        {/* Welcome card */}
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

        {/* Sections grid */}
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

        {/* Profile info */}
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
