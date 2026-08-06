import React, { useState, useEffect, useRef, useMemo, useCallback, Suspense, lazy } from 'react';
import { supabase } from './supabase.js';

const AthleteView = lazy(() => import('./AthleteView.jsx'));
const CoachAthleteDiet = lazy(() => import('./CoachAthleteDiet.jsx'));

export const UserContext = React.createContext(null);

function decodeJwtPayload(token) {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

// L'evento PASSWORD_RECOVERY viene emesso una sola volta, quando Supabase legge il token dalla
// URL del link ricevuto via email — un semplice ricaricamento della pagina dopo quel momento (ma
// prima di aver impostato la nuova password) lo perde per sempre, e senza un altro segnale il
// coach/atleta si ritroverebbe nell'app normale invece che obbligato a scegliere una password
// nuova. Il claim "amr" (authentication methods reference) del JWT resta invece marcato
// "recovery" indipendentemente dai reload, quindi è il controllo che conta davvero.
function isRecoverySession(session) {
  const payload = session?.access_token ? decodeJwtPayload(session.access_token) : null;
  return Array.isArray(payload?.amr) && payload.amr.some(e => e?.method === 'recovery');
}

function LoadingScreen() {
  return (
    <div style={{ minHeight: '100vh', background: '#09090b', color: '#a1a1aa', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>
      Caricamento...
    </div>
  );
}

export default function AuthGate({ children }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  // Il link "password dimenticata" ricevuto via email apre l'app con questo evento dedicato:
  // va intercettato prima che l'utente si ritrovi nell'app normale senza aver mai scelto una
  // nuova password (la sessione creata da quel link è valida solo per questo).
  const [recuperoPassword, setRecuperoPassword] = useState(false);


  useEffect(() => {
    const apri = () => setShowSettings(true);
    window.addEventListener('apri-impostazioni', apri);
    return () => window.removeEventListener('apri-impostazioni', apri);
  }, []);
  // Traccia l'ultimo userId richiesto: se due chiamate a loadProfile si sovrappongono (logout e
  // login come utente diverso nello stesso browser, evento duplicato SIGNED_IN/INITIAL_SESSION) e
  // rispondono in ordine invertito, senza questo controllo il profilo dell'utente sbagliato
  // potrebbe sovrascrivere quello corretto nello stato.
  const latestProfileRequestRef = useRef(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (isRecoverySession(session)) setRecuperoPassword(true);
      if (session) loadProfile(session.user.id);
      else setLoading(false);
    }).catch((e) => {
      // Senza questo, una sessione persistita corrotta o un errore interno del SDK lascerebbero
      // l'app bloccata per sempre sulla schermata "Caricamento..." senza alcun modo di uscirne.
      console.error('Errore inizializzazione sessione:', e);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || isRecoverySession(session)) setRecuperoPassword(true);
      setSession(session);
      if (session) loadProfile(session.user.id);
      else {
        // Invalida anche eventuali richieste di profilo già in volo: senza, una risposta lenta
        // per l'utente appena disconnesso potrebbe ripopolare "profile" con i suoi dati dopo il
        // logout (il guard in loadProfile confronta contro questo ref, che va aggiornato anche qui).
        latestProfileRequestRef.current = null;
        setProfile(null);
        setLoading(false);
        // Senza questo, "recuperoPassword" resterebbe bloccato a true dopo un logout partito dalla
        // schermata di recupero (es. "Torna al login"): il prossimo login normale nella stessa scheda
        // ritroverebbe il flag ancora attivo e l'utente resterebbe intrappolato su "Imposta nuova
        // password" anche con una sessione del tutto normale.
        setRecuperoPassword(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadProfile = async (userId) => {
    latestProfileRequestRef.current = userId;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
      if (latestProfileRequestRef.current !== userId) return;
      setProfile(data || { id: userId, name: 'Utente', role: 'athlete' });
    } catch (e) {
      console.error('Errore caricamento profilo:', e);
      if (latestProfileRequestRef.current !== userId) return;
      setProfile({ id: userId, name: 'Utente', role: 'athlete' });
    }
    if (latestProfileRequestRef.current === userId) setLoading(false);
  };

  const signOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) console.error('Errore durante il logout:', error);
    } catch (e) {
      console.error('Errore durante il logout:', e);
    } finally {
      // La cache locale del coach (src/App.jsx, STORAGE_KEY) non è legata all'utente: se un altro
      // coach accede da questo stesso browser vedrebbe per un istante i clienti del coach precedente.
      // Va rimossa comunque, anche se la chiamata remota fallisce (es. offline).
      localStorage.removeItem('gymtrainer-data-v1');
    }
  }, []);

  // refreshProfile legge session.user.id al momento della chiamata: è sicuro perché questa funzione
  // viene esposta ai consumer solo tramite UserContext.Provider, che (vedi il return più sotto) viene
  // montato solo quando "session" è già garantita non nulla; se la sessione termina, l'intero
  // sottoalbero smonta insieme al Provider prima che "session" possa tornare null.
  const refreshProfile = useCallback(() => loadProfile(session.user.id), [session]);

  // Senza useMemo, questo oggetto sarebbe una nuova identità ad ogni render di AuthGate (incluso
  // per stato locale non correlato come showSettings), facendo ri-renderizzare inutilmente ogni
  // consumer di UserContext (App.jsx, AthleteView.jsx).
  const contextValue = useMemo(
    () => ({ session, profile, signOut, refreshProfile }),
    [session, profile, signOut, refreshProfile]
  );

  if (loading) {
    return <LoadingScreen />;
  }

  // Va controllato prima di "!session": il link di recupero crea comunque una sessione
  // (temporanea, valida solo per impostare la nuova password), quindi senza questo controllo
  // l'utente finirebbe dritto nell'app invece che nella schermata "Imposta nuova password".
  // Richiede anche "session" perché ImpostaNuovaPassword può fare signOut() (link scaduto/non
  // valido): senza questa condizione resterebbe bloccata lì anche a sessione ormai assente.
  if (recuperoPassword && session) {
    return (
      <ImpostaNuovaPassword
        onCompletato={() => setRecuperoPassword(false)}
        onAnnulla={() => setRecuperoPassword(false)}
      />
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  const isCoach = profile?.role === 'coach';

  const btnStyle = {
    position: 'fixed',
    width: '44px',
    height: '44px',
    borderRadius: '50%',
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
  };

  return (
    <UserContext.Provider value={contextValue}>
      {isCoach ? children : <Suspense fallback={<LoadingScreen />}><AthleteView /></Suspense>}

      {isCoach && (
        <button
          onClick={() => setShowSettings(true)}
          title="Impostazioni"
          style={{ ...btnStyle, bottom: '164px', right: '16px', background: '#3f3f46' }}
        >⚙</button>
      )}

      <button
        onClick={signOut}
        title="Esci"
        style={{ ...btnStyle, bottom: '110px', right: '16px', background: '#ef4444' }}
      >⎋</button>

      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} userId={session.user.id} />
      )}
    </UserContext.Provider>
  );
}

function SettingsPanel({ onClose, userId }) {
  const [tab, setTab] = useState('codes');
  const [codes, setCodes] = useState([]);
  const [athletes, setAthletes] = useState([]);
  const [newCode, setNewCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);
  const [viewingAthlete, setViewingAthlete] = useState(null);

  useEffect(() => {
    loadCodes();
    loadAthletes();
  }, []);

  const loadCodes = async () => {
    const { data, error } = await supabase
      .from('invitation_codes')
      .select('*')
      .eq('coach_id', userId)
      .order('created_at', { ascending: false });
    if (error) { console.error('Errore caricamento codici invito:', error); setMsg({ type: 'error', text: 'Errore nel caricamento dei codici, riprova.' }); return; }
    setCodes(data || []);
  };

  const loadAthletes = async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('coach_id', userId);
    if (error) { console.error('Errore caricamento atleti:', error); return; }
    setAthletes(data || []);
  };

  const handleGenerate = async () => {
    setMsg(null);
    const cleanCode = newCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (cleanCode.length < 4) {
      setMsg({ type: 'error', text: 'Il codice deve essere di almeno 4 caratteri (solo lettere, numeri, trattini)' });
      return;
    }

    setLoading(true);
    const { error } = await supabase
      .from('invitation_codes')
      .insert({ code: cleanCode, coach_id: userId, used: false });

    if (error) {
      if (error.code === '23505' || error.message.includes('duplicate')) {
        setMsg({ type: 'error', text: 'Codice gia esistente, scegline un altro' });
      } else {
        setMsg({ type: 'error', text: 'Errore: ' + error.message });
      }
    } else {
      setMsg({ type: 'success', text: 'Codice creato: ' + cleanCode });
      setNewCode('');
      loadCodes();
    }
    setLoading(false);
  };

  const handleDeleteCode = async (id, code) => {
    if (!window.confirm('Eliminare il codice ' + code + '?')) return;
    const { error } = await supabase.from('invitation_codes').delete().eq('id', id);
    if (error) { console.error('Errore eliminazione codice invito:', error); setMsg({ type: 'error', text: 'Errore durante l\'eliminazione, riprova.' }); return; }
    loadCodes();
  };

  const copyToClipboard = (code) => {
    if (!navigator.clipboard?.writeText) {
      setMsg({ type: 'error', text: 'Impossibile copiare automaticamente. Codice: ' + code });
      return;
    }
    navigator.clipboard.writeText(code).then(
      () => { setMsg({ type: 'success', text: 'Codice copiato: ' + code }); setTimeout(() => setMsg(null), 2000); },
      () => { setMsg({ type: 'error', text: 'Impossibile copiare automaticamente. Codice: ' + code }); }
    );
  };

  const tabBtnStyle = (active) => ({
    flex: 1,
    padding: '12px',
    background: 'transparent',
    border: 'none',
    color: active ? '#ef4444' : '#a1a1aa',
    borderBottom: active ? '2px solid #ef4444' : '2px solid transparent',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '11px',
    letterSpacing: '0.05em',
  });

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', fontFamily: 'Manrope, sans-serif' }}>
      <div style={{ background: '#18181b', border: '1px solid #27272a', borderRadius: '16px', width: '100%', maxWidth: '500px', maxHeight: '85vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', color: 'white' }}>
        <div style={{ padding: '16px', borderBottom: '1px solid #27272a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 'bold' }}>Impostazioni</h2>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#a1a1aa', fontSize: '24px', cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>

        <div style={{ display: 'flex', borderBottom: '1px solid #27272a' }}>
          <button onClick={() => setTab('codes')} style={tabBtnStyle(tab === 'codes')}>
            CODICI INVITO ({codes.length})
          </button>
          <button onClick={() => setTab('athletes')} style={tabBtnStyle(tab === 'athletes')}>
            ATLETI ({athletes.length})
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
          {tab === 'codes' && (
            <>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.15em', color: 'white', marginBottom: '6px', display: 'block', fontWeight: 'bold' }}>Crea nuovo codice</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    value={newCode}
                    onChange={e => setNewCode(e.target.value.toUpperCase())}
                    placeholder="es. MARIO-ROSSI"
                    style={{ flex: 1, background: '#27272a', border: '1px solid #3f3f46', borderRadius: '8px', padding: '10px 12px', color: 'white', fontSize: '14px', outline: 'none', boxSizing: 'border-box' }}
                  />
                  <button
                    onClick={handleGenerate}
                    disabled={loading}
                    style={{ padding: '10px 16px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '8px', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', opacity: loading ? 0.5 : 1, whiteSpace: 'nowrap' }}
                  >CREA</button>
                </div>
                <div style={{ fontSize: '10px', color: '#71717a', marginTop: '6px' }}>
                  Solo lettere, numeri e trattini. Min 4 caratteri.
                </div>
              </div>

              {msg && (
                <div style={{ marginBottom: '12px', padding: '10px', borderRadius: '8px', fontSize: '12px',
                  background: msg.type === 'error' ? 'rgba(239,68,68,0.15)' : 'rgba(16,185,129,0.15)',
                  color: msg.type === 'error' ? '#fca5a5' : '#6ee7b7',
                  border: '1px solid ' + (msg.type === 'error' ? 'rgba(239,68,68,0.4)' : 'rgba(16,185,129,0.4)')
                }}>{msg.text}</div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {codes.length === 0 && (
                  <div style={{ textAlign: 'center', color: '#71717a', fontSize: '13px', padding: '24px' }}>
                    Nessun codice ancora. Creane uno qui sopra!
                  </div>
                )}
                {codes.map(c => (
                  <div key={c.id} style={{ background: '#0f0f12', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '15px', fontWeight: 'bold', letterSpacing: '0.05em', wordBreak: 'break-all' }}>{c.code}</div>
                      <div style={{ fontSize: '10px', color: c.used ? '#71717a' : '#6ee7b7', marginTop: '2px', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                        {c.used ? '✓ Utilizzato' : '○ Disponibile'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {!c.used && (
                        <button onClick={() => copyToClipboard(c.code)} title="Copia" style={{ padding: '8px 12px', background: '#27272a', border: 'none', borderRadius: '6px', color: 'white', fontSize: '13px', cursor: 'pointer' }}>📋</button>
                      )}
                      <button onClick={() => handleDeleteCode(c.id, c.code)} title="Elimina" style={{ padding: '8px 12px', background: '#27272a', border: 'none', borderRadius: '6px', color: '#fca5a5', fontSize: '13px', cursor: 'pointer' }}>🗑</button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'athletes' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {athletes.length === 0 && (
                <div style={{ textAlign: 'center', color: '#71717a', fontSize: '13px', padding: '24px' }}>
                  Nessun atleta registrato ancora.<br/>
                  Crea un codice invito e dallo al tuo cliente!
                </div>
              )}
              {athletes.map(a => (
                <div key={a.id} onClick={() => setViewingAthlete(a)} style={{ background: '#0f0f12', border: '1px solid #27272a', borderRadius: '10px', padding: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 'bold' }}>{a.name || 'Senza nome'} {a.surname || ''}</div>
                    <div style={{ fontSize: '10px', color: '#a1a1aa', marginTop: '4px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Tocca per vedere il diario 🍎
                    </div>
                  </div>
                  <div style={{ fontSize: '20px', color: '#52525b', flexShrink: 0 }}>›</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {viewingAthlete && (
        <Suspense fallback={<LoadingScreen />}>
          <CoachAthleteDiet
            athleteId={viewingAthlete.id}
            athleteName={((viewingAthlete.name || '') + ' ' + (viewingAthlete.surname || '')).trim() || 'Atleta'}
            coachId={userId}
            onClose={() => setViewingAthlete(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

function AuthScreen() {
  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'reset'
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
      // Non chiudere qui il loading: il redirect nell'app avviene tramite AuthGate che osserva il
      // cambio di sessione. È comunque una rete di sicurezza esplicita (non solo l'unmount di
      // questo componente) così il pulsante non resta bloccato su "Attendere..." se quel redirect
      // dovesse tardare per qualsiasi motivo.
      setLoading(false);
    } catch (e) {
      setError('Errore di connessione: ' + e.message);
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setError(''); setInfo(''); setLoading(true);
    try {
      const cleanCode = inviteCode.trim().toUpperCase();
      const { data: inviteRows, error: inviteError } = await supabase
        .rpc('validate_invitation_code', { p_code: cleanCode });

      const invite = inviteRows?.[0];
      if (inviteError || !invite) {
        setError('Codice invito non valido o gia utilizzato');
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
        return;
      }

      if (data.user) {
        const { error: surnameError } = await supabase.from('profiles').update({ surname }).eq('id', data.user.id);
        const { data: redeemed, error: redeemError } = await supabase.rpc('redeem_invitation_code', { p_code: cleanCode, p_user_id: data.user.id });
        if (surnameError || redeemError || !redeemed) {
          console.error('Errore post-registrazione:', surnameError || redeemError || 'codice non riscattato');
          setInfo('Registrazione completata, ma alcuni dati potrebbero non essere stati salvati correttamente. Contatta il coach se qualcosa non funziona.');
          setMode('login');
          return;
        }
      }

      setInfo('Registrazione completata! Ora puoi accedere.');
      setMode('login');
    } catch (e) {
      setError('Errore di connessione: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (!email) {
      setError('Inserisci la tua email.');
      return;
    }
    setError(''); setInfo(''); setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      if (error) throw error;
      setInfo("Ti abbiamo inviato un'email con il link per reimpostare la password.");
    } catch (e) {
      setError('Errore: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const submit = (e) => {
    e?.preventDefault?.();
    if (mode === 'login') handleLogin();
    else if (mode === 'signup') handleSignup();
    else handleReset();
  };

  const cambiaMode = (nuovaMode) => {
    setMode(nuovaMode);
    setError('');
    setInfo('');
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
          {mode !== 'reset' && (
            <div style={{ display: 'flex', gap: '4px', background: '#09090b', padding: '4px', borderRadius: '12px', marginBottom: '20px' }}>
              <button
                type="button"
                onClick={() => cambiaMode('login')}
                style={{ flex: 1, padding: '8px', borderRadius: '8px', fontSize: '12px', fontWeight: 'bold', border: 'none', cursor: 'pointer', background: mode === 'login' ? '#ef4444' : 'transparent', color: mode === 'login' ? 'white' : '#a1a1aa' }}
              >Accedi</button>
              <button
                type="button"
                onClick={() => cambiaMode('signup')}
                style={{ flex: 1, padding: '8px', borderRadius: '8px', fontSize: '12px', fontWeight: 'bold', border: 'none', cursor: 'pointer', background: mode === 'signup' ? '#ef4444' : 'transparent', color: mode === 'signup' ? 'white' : '#a1a1aa' }}
              >Registrati</button>
            </div>
          )}

          {mode === 'reset' && (
            <>
              <h1 style={{ fontSize: '16px', fontWeight: 'bold', margin: '0 0 4px' }}>Recupera password</h1>
              <p style={{ fontSize: '12px', color: '#a1a1aa', margin: '0 0 16px' }}>Inserisci la tua email per ricevere il link di reset.</p>
            </>
          )}

          <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {mode === 'signup' && (
              <>
                <div>
                  <label style={labelStyle}>Codice invito</label>
                  <input value={inviteCode} onChange={e => setInviteCode(e.target.value)} placeholder="es. MARIO-ROSSI" style={inputStyle} required />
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
            {mode !== 'reset' && (
              <div>
                <label style={labelStyle}>Password</label>
                <input type="password" value={password} onChange={e => setPassword(e.target.value)} style={inputStyle} required minLength={6} />
              </div>
            )}

            {mode === 'login' && (
              <button
                type="button"
                onClick={() => cambiaMode('reset')}
                style={{ background: 'none', border: 'none', color: '#a1a1aa', fontSize: '12px', textAlign: 'right', cursor: 'pointer', padding: 0, marginTop: '-4px' }}
              >
                Password dimenticata?
              </button>
            )}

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
              {loading ? 'Attendere...' : mode === 'login' ? 'Accedi' : mode === 'signup' ? 'Registrati' : 'Invia link'}
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => cambiaMode('login')}
                style={{ width: '100%', background: 'none', border: 'none', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer', padding: '4px 0' }}
              >
                Torna al login
              </button>
            )}
          </form>
        </div>

        <div style={{ textAlign: 'center', fontSize: '10px', color: '#71717a', marginTop: '16px' }}>
          {mode === 'login'
            ? 'Sei un nuovo cliente? Usa il codice invito che ti ha mandato il coach.'
            : mode === 'signup'
              ? 'Hai bisogno di un codice invito per registrarti come atleta.'
              : ''}
        </div>
      </div>
    </div>
  );
}

// Schermata mostrata dopo che l'utente ha cliccato il link "password dimenticata" ricevuto via
// email: Supabase apre una sessione di recupero (evento PASSWORD_RECOVERY, intercettata sopra)
// valida solo per impostare una nuova password, non per usare subito l'app.
function ImpostaNuovaPassword({ onCompletato, onAnnulla }) {
  const [password, setPassword] = useState('');
  const [conferma, setConferma] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [annullando, setAnnullando] = useState(false);

  // Se il link di recupero è scaduto o già usato, updateUser fallisce sempre: senza questa via
  // di uscita l'unico modo per lasciare questa schermata sarebbe un reload della pagina.
  const handleAnnulla = async () => {
    if (annullando) return;
    setAnnullando(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) console.error('Errore uscita da recupero password:', error);
    } catch (e) {
      console.error('Errore uscita da recupero password:', e);
    } finally {
      // Belt-and-suspenders rispetto al reset che avviene già nel listener onAuthStateChange
      // (evento SIGNED_OUT in AuthGate): resettiamo esplicitamente anche qui così l'uscita dalla
      // schermata di recupero non dipende unicamente dalla propagazione di quell'evento.
      onAnnulla?.();
      setAnnullando(false);
    }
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

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!password || !conferma) {
      setError('Compila entrambi i campi.');
      return;
    }
    if (password !== conferma) {
      setError('Le password non coincidono.');
      return;
    }
    setError(''); setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      onCompletato();
    } catch (e2) {
      setError('Errore: ' + e2.message);
    } finally {
      setLoading(false);
    }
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
          <h2 style={{ fontSize: '16px', fontWeight: 'bold', margin: '0 0 4px' }}>Imposta nuova password</h2>
          <p style={{ fontSize: '12px', color: '#a1a1aa', margin: '0 0 16px' }}>Scegli la nuova password per il tuo account.</p>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <label style={labelStyle}>Nuova password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} style={inputStyle} required minLength={6} placeholder="••••••••" />
            </div>
            <div>
              <label style={labelStyle}>Conferma password</label>
              <input type="password" value={conferma} onChange={e => setConferma(e.target.value)} style={inputStyle} required minLength={6} placeholder="••••••••" />
            </div>

            {error && (
              <div style={{ fontSize: '12px', color: '#fca5a5', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '8px', padding: '10px', wordBreak: 'break-word' }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{ width: '100%', padding: '12px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer', opacity: loading ? 0.5 : 1 }}
            >
              {loading ? 'Attendere...' : 'Salva password'}
            </button>
            <button
              type="button"
              onClick={handleAnnulla}
              disabled={loading || annullando}
              style={{ width: '100%', background: 'none', border: 'none', color: '#a1a1aa', fontSize: '13px', cursor: 'pointer', padding: '4px 0', opacity: (loading || annullando) ? 0.5 : 1 }}
            >
              Torna al login
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
