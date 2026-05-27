import React, { useState, useEffect } from 'react';
import { supabase } from './supabase.js';

export default function AuthGate({ children }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [debugMsg, setDebugMsg] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) loadProfile(session.user.id);
      else setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) loadProfile(session.user.id);
      else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadProfile = async (userId) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (error) {
        setDebugMsg('Errore profilo: ' + error.message);
      }
      setProfile(data || { id: userId, name: 'Utente' });
    } catch (e) {
      setDebugMsg('Errore: ' + e.message);
      setProfile({ id: userId, name: 'Utente' });
    }
    setLoading(false);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', background: '#09090b', color: '#a1a1aa', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>
        Caricamento...
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  return (
    <UserContext.Provider value={{ session, profile, signOut, refreshProfile: () => loadProfile(session.user.id) }}>
      {children}
      {debugMsg && (
        <div style={{ position: 'fixed', top: '8px', left: '8px', right: '8px', background: '#fbbf24', color: '#000', padding: '8px', fontSize: '11px', borderRadius: '8px', zIndex: 9998 }}>
          {debugMsg}
        </div>
      )}
      <button
        onClick={signOut}
        title="Esci"
        style={{
          position: 'fixed',
          bottom: '16px',
          right: '16px',
          width: '44px',
          height: '44px',
          borderRadius: '50%',
          background: '#ef4444',
          color: 'white',
          border: 'none',
          boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
          cursor: 'pointer',
          fontSize: '18px',
          fontWeight: 'bold',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >⎋</button>
    </UserContext.Provider>
  );
}

export const UserContext = React.createContext(null);

function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [surname, setSurname] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState('');

  const handleLogin = async () => {
    setError(''); setInfo(''); setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError('ERRORE: ' + error.message);
        setLoading(false);
        return;
      }
      if (!data.session) {
        setError('Nessuna sessione creata. Controlla email e password.');
        setLoading(false);
        return;
      }
    } catch (e) {
      setError('Errore di connessione: ' + e.message);
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setError(''); setInfo(''); setLoading(true);

    const { data: invite, error: inviteError } = await supabase
      .from('invitation_codes')
      .select('*')
      .eq('code', inviteCode.trim().toUpperCase())
      .eq('used', false)
      .maybeSingle();

    if (inviteError || !invite) {
      setError('Codice invito non valido o gia utilizzato');
      setLoading(false);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          role: 'athlete',
          coach_id: invite.coach_id,
          name: name,
        },
      },
    });

    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    if (data.user) {
      await supabase.from('profiles').update({ surname }).eq('id', data.user.id);
      await supabase.from('invitation_codes').update({
        used: true,
        used_by: data.user.id,
      }).eq('id', invite.id);
    }

    setInfo('Registrazione completata! Ora puoi accedere.');
    setMode('login');
    setLoading(false);
  };

  const submit = (e) => {
    e?.preventDefault?.();
    if (mode === 'login') handleLogin();
    else handleSignup();
  };

  const inputStyle = {
    width: '100%',
    background: '#27272a',
    border: '1px solid #3f3f46',
    borderRadius: '8px',
    padding: '10px 12px',
    fontSize: '14px',
    color: 'white',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const labelStyle = {
    fontSize: '10px',
    textTransform: 'uppercase',
    letterSpacing: '0.15em',
    color: 'white',
    fontWeight: 'bold',
    marginBottom: '6px',
    display: 'block',
  };

  return (
    <div style={{ minHeight: '100vh', background: '#09090b', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', fontFamily: 'Manrope, sans-serif' }}>
      <div style={{ width: '100%', maxWidth: '380px' }}>
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <div style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.25em', color: '#ef4444', fontWeight: 'bold', marginBottom: '8px' }}>Preparatore</div>
          <h1 style={{ fontFamily: 'Bebas Neue, sans-serif', fontSize: '48px', lineHeight: 0.9, letterSpacing: '0.02em', margin: 0 }}>
            ALESSANDRO<br />GIANELLA
          </h1>
        </div>

        <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', padding: '20px' }}>
          <div style={{ display: 'flex', gap: '4px', background: '#09090b', padding: '4px', borderRadius: '12px', marginBottom: '20px' }}>
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); setInfo(''); }}
              style={{ flex: 1, padding: '8px', borderRadius: '8px', fontSize: '12px', fontWeight: 'bold', border: 'none', cursor: 'pointer', background: mode === 'login' ? '#ef4444' : 'transparent', color: mode === 'login' ? 'white' : '#a1a1aa' }}
            >Accedi</button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setError(''); setInfo(''); }}
              style={{ flex: 1, padding: '8px', borderRadius: '8px', fontSize: '12px', fontWeight: 'bold', border: 'none', cursor: 'pointer', background: mode === 'signup' ? '#ef4444' : 'transparent', color: mode === 'signup' ? 'white' : '#a1a1aa' }}
            >Registrati</button>
          </div>

          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {mode === 'signup' && (
              <>
                <div>
                  <label style={labelStyle}>Codice invito</label>
                  <input value={inviteCode} onChange={e => setInviteCode(e.target.value)} placeholder="es. MR-2024" style={inputStyle} required />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label style={labelStyle}>Nome</label>
                    <input value={name} onChange={e => setName(e.target.value)} style={inputStyle} required />
                  </div>
                  <div>
                    <label style={labelStyle}>Cognome</label>
                    <input value={surname} onChange={e => setSurname(e.target.value)} style={inputStyle} required />
                  </div>
                </div>
              </>
            )}
            <div>
              <label style={labelStyle}>Email</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} style={inputStyle} required autoCapitalize="none" autoCorrect="off" />
            </div>
            <div>
              <label style={labelStyle}>Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} style={inputStyle} required minLength={6} />
            </div>

            {error && (
              <div style={{ fontSize: '12px', color: '#fca5a5', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '10px', wordBreak: 'break-word' }}>
                {error}
              </div>
            )}
            {info && (
              <div style={{ fontSize: '12px', color: '#6ee7b7', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: '8px', padding: '8px' }}>
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{ width: '100%', padding: '12px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', opacity: loading ? 0.5 : 1 }}
            >
              {loading ? 'Attendere...' : (mode === 'login' ? 'Accedi' : 'Registrati')}
            </button>
          </form>
        </div>

        <div style={{ textAlign: 'center', fontSize: '10px', color: '#71717a', marginTop: '16px' }}>
          {mode === 'login'
            ? 'Sei un nuovo cliente? Usa il codice invito che ti ha mandato il coach.'
            : 'Hai bisogno di un codice invito per registrarti come atleta.'}
        </div>
      </div>
    </div>
  );
}
