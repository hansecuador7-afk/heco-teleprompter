import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { requestPersistentStorage } from './lib/db';
import { ScriptsProvider } from './state/ScriptsContext';
import { SettingsProvider } from './state/SettingsContext';
import { ToastProvider } from './state/ToastContext';

/** Actualiza la PWA en segundo plano cuando hay una versión nueva. */
registerSW({ immediate: true });

function Bootstrap() {
  useEffect(() => {
    void requestPersistentStorage();
  }, []);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <SettingsProvider>
        <ToastProvider>
          <ScriptsProvider>
            <Bootstrap />
            <App />
          </ScriptsProvider>
        </ToastProvider>
      </SettingsProvider>
    </ErrorBoundary>
  </StrictMode>,
);
