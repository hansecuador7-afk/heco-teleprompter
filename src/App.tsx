import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Empty } from './components/ui';
import { useScripts } from './state/ScriptsContext';
import Dashboard from './pages/Dashboard';
import ScriptsPage from './pages/ScriptsPage';
import EditorPage from './pages/EditorPage';
import TeleprompterPage from './pages/TeleprompterPage';
import StudioPage from './pages/StudioPage';
import RecordingsPage from './pages/RecordingsPage';
import RecordingDetail from './pages/RecordingDetail';
import SettingsPage from './pages/SettingsPage';

/** Si IndexedDB falla al arrancar, se muestra el motivo y un botón de reintento en lugar de una pantalla vacía. */
function StartupError() {
  const { error, reload } = useScripts();
  return (
    <div className="page">
      <div className="card error-card">
        <h2>No se puede acceder al almacenamiento local</h2>
        <p className="muted">{error}</p>
        <p className="small muted">Prueba a cerrar otras pestañas de HECOtelempromter y a desactivar el modo privado del navegador.</p>
        <button className="btn btn-primary" onClick={() => void reload()}>
          Reintentar
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const { error } = useScripts();

  if (error) {
    return (
      <HashRouter>
        <AppShell />
        <StartupError />
      </HashRouter>
    );
  }

  return (
    <HashRouter>
      <Routes>
        <Route path="/teleprompter" element={<TeleprompterPage />} />
        <Route path="/teleprompter/:id" element={<TeleprompterPage />} />
        <Route path="/estudio" element={<StudioPage />} />
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="guiones" element={<ScriptsPage />} />
          <Route path="editor/:id" element={<EditorPage />} />
          <Route path="grabaciones" element={<RecordingsPage />} />
          <Route path="grabaciones/:id" element={<RecordingDetail />} />
          <Route path="configuracion" element={<SettingsPage />} />
          <Route
            path="*"
            element={
              <div className="page">
                <Empty icon="home" title="Página no encontrada">
                  Vuelve al inicio desde el menú.
                </Empty>
              </div>
            }
          />
        </Route>
      </Routes>
    </HashRouter>
  );
}
