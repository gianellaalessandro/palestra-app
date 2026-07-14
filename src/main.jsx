import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import AuthGate from './AuthGate.jsx';
import './index.css';

const App = lazy(() => import('./App.jsx'));

function LoadingScreen() {
  return (
    <div style={{ minHeight: '100vh', background: '#09090b', color: '#a1a1aa', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>
      Caricamento...
    </div>
  );
}

// Senza questo, un errore non gestito in un punto qualsiasi dell'app (bug, dato inatteso dal
// server, incompatibilità di un browser) smonta tutto React e lascia visibile solo lo sfondo
// scuro fisso di index.css (html/body/#root { background: #0a0a0b }): schermo nero muto,
// indistinguibile da "l'app non si apre", senza alcun messaggio né modo di recuperare.
class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('Errore non gestito:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: '100vh', background: '#09090b', color: 'white', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', fontFamily: "'Manrope', -apple-system, sans-serif" }}>
          <div style={{ fontSize: '16px', fontWeight: 700, marginBottom: '8px' }}>Si è verificato un errore</div>
          <div style={{ fontSize: '13px', color: '#a1a1aa', marginBottom: '22px', maxWidth: '320px', lineHeight: 1.5 }}>
            Qualcosa non ha funzionato come previsto. Prova a ricaricare la pagina.
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{ padding: '11px 28px', borderRadius: '10px', background: '#ef4444', color: 'white', border: 'none', fontWeight: 700, fontSize: '14px', cursor: 'pointer' }}
          >
            Ricarica
          </button>
          {/* Dettaglio tecnico temporaneo per diagnosticare il crash segnalato da un cliente:
              se ricompare, permette di leggere il vero errore da uno screenshot invece di dover
              accedere agli strumenti sviluppatore del suo telefono. Da rimuovere una volta risolto. */}
          <div style={{ marginTop: '28px', fontSize: '11px', color: '#52525b', fontFamily: 'monospace', maxWidth: '90vw', wordBreak: 'break-word' }}>
            {String(this.state.error?.message || this.state.error)}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <AuthGate>
        <Suspense fallback={<LoadingScreen />}>
          <App />
        </Suspense>
      </AuthGate>
    </RootErrorBoundary>
  </React.StrictMode>
);
