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

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthGate>
      <Suspense fallback={<LoadingScreen />}>
        <App />
      </Suspense>
    </AuthGate>
  </React.StrictMode>
);
