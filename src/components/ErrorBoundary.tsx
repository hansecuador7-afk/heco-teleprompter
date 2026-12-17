import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/** Evita una pantalla en blanco si algo falla: muestra el error y permite recargar sin perder los datos guardados. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('HECOtelempromter:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fatal">
        <h1>Algo salió mal</h1>
        <p>Tus guiones y grabaciones guardados en este dispositivo no se han borrado.</p>
        <pre>{this.state.error.message}</pre>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
          Recargar HECOtelempromter
        </button>
      </div>
    );
  }
}
