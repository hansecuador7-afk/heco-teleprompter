import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { Dialog, Stat } from '../components/ui';
import { countCharsNoSpaces, countWords, formatReading, readingSeconds, titleFromFilename } from '../lib/text';
import { useScripts } from '../state/ScriptsContext';
import { useToast } from '../state/ToastContext';
import type { Script } from '../types';

export default function EditorPage() {
  const { id } = useParams();
  const { getScript, loading } = useScripts();
  const script = id ? getScript(id) : undefined;

  if (loading && !script) return <div className="page muted">Cargando guion…</div>;
  if (!script) {
    return (
      <div className="page">
        <div className="card error-card">
          <h2>Guion no encontrado</h2>
          <p className="muted">Puede que se haya eliminado.</p>
          <Link to="/guiones" className="btn btn-primary">
            Volver a mis guiones
          </Link>
        </div>
      </div>
    );
  }
  return <Editor key={script.id} script={script} />;
}

function Editor({ script }: { script: Script }) {
  const { updateScript, deleteScript, duplicateScript } = useScripts();
  const navigate = useNavigate();
  const toast = useToast();
  const [title, setTitle] = useState(script.title);
  const [content, setContent] = useState(script.content);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [, bump] = useReducer((x: number) => x + 1, 0);

  const titleRef = useRef(title);
  const contentRef = useRef(content);
  const saveTimer = useRef<number | undefined>(undefined);
  const dirty = useRef(false);

  /** Historial de deshacer: se confirma una entrada cuando el usuario pausa de escribir. */
  const committed = useRef(script.content);
  const past = useRef<string[]>([]);
  const future = useRef<string[]>([]);
  const snapTimer = useRef<number | undefined>(undefined);

  const flushSave = useCallback(async () => {
    window.clearTimeout(saveTimer.current);
    if (!dirty.current) return;
    dirty.current = false;
    setSaveState('saving');
    const ok = await updateScript(script.id, { title: titleRef.current.trim() || 'Sin título', content: contentRef.current });
    setSaveState(ok ? 'saved' : 'error');
  }, [script.id, updateScript]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setSaveState('saving');
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void flushSave(), 450);
  }, [flushSave]);

  useEffect(
    () => () => {
      window.clearTimeout(snapTimer.current);
      void flushSave();
    },
    [flushSave],
  );

  const flushSnapshot = useCallback(() => {
    window.clearTimeout(snapTimer.current);
    if (contentRef.current !== committed.current) {
      past.current.push(committed.current);
      if (past.current.length > 300) past.current.shift();
      committed.current = contentRef.current;
      future.current = [];
      bump();
    }
  }, []);

  function onContent(next: string) {
    contentRef.current = next;
    setContent(next);
    scheduleSave();
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(flushSnapshot, 700);
  }

  function applyHistory(push: string[], pop: string[]) {
    push.push(contentRef.current);
    const value = pop.pop() ?? '';
    committed.current = value;
    contentRef.current = value;
    setContent(value);
    scheduleSave();
    bump();
  }

  const undo = useCallback(() => {
    flushSnapshot();
    if (past.current.length === 0) return;
    applyHistory(future.current, past.current);
  }, [flushSnapshot]);

  const redo = useCallback(() => {
    flushSnapshot();
    if (future.current.length === 0) return;
    applyHistory(past.current, future.current);
  }, [flushSnapshot]);

  const stats = useMemo(
    () => ({
      words: countWords(content),
      chars: content.length,
      charsNoSpaces: countCharsNoSpaces(content),
      seconds: readingSeconds(content),
    }),
    [content],
  );

  async function onImport(file: File | undefined) {
    if (!file) return;
    if (!/\.txt$/i.test(file.name) && file.type !== 'text/plain') {
      toast.show('Selecciona un archivo .txt.', 'error');
      return;
    }
    if (content.trim() && !window.confirm('Esto reemplazará el contenido actual. ¿Continuar?')) return;
    const text = (await file.text()).replace(/\r\n/g, '\n');
    flushSnapshot();
    if (!title.trim() || title === 'Nuevo guion') {
      titleRef.current = titleFromFilename(file.name);
      setTitle(titleRef.current);
    }
    onContent(text);
  }

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(content);
      toast.show('Guion copiado al portapapeles.', 'success');
    } catch {
      toast.show('No se pudo copiar. Selecciona el texto y usa Ctrl+C.', 'error');
    }
  }

  async function onDuplicate() {
    await flushSave();
    const copy = await duplicateScript(script.id);
    if (copy) navigate(`/editor/${copy.id}`);
  }

  async function onDelete() {
    const ok = await deleteScript(script.id);
    if (ok) {
      toast.show('Guion eliminado.', 'success');
      navigate('/guiones');
    }
  }

  async function onToggleFavorite() {
    await updateScript(script.id, { favorite: !script.favorite }, false);
  }

  const canUndo = past.current.length > 0;
  const canRedo = future.current.length > 0;
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <div className="page editor-page">
      <header className="editor-head">
        <Link to="/guiones" className="btn btn-ghost btn-sm">
          <Icon name="back" size={16} /> Mis guiones
        </Link>
        <span className={`save-state ${saveState}`} role="status">
          {saveState === 'saving' ? 'Guardando…' : saveState === 'error' ? 'Error al guardar' : 'Guardado'}
        </span>
        <div className="head-actions">
          <button className="btn btn-icon btn-ghost" onClick={undo} disabled={!canUndo} aria-label="Deshacer (Ctrl+Z)" title="Deshacer (Ctrl+Z)">
            <Icon name="undo" />
          </button>
          <button className="btn btn-icon btn-ghost" onClick={redo} disabled={!canRedo} aria-label="Rehacer (Ctrl+Y)" title="Rehacer (Ctrl+Y)">
            <Icon name="redo" />
          </button>
          <button
            className={`btn btn-icon btn-ghost ${script.favorite ? 'fav' : ''}`}
            onClick={onToggleFavorite}
            aria-label={script.favorite ? 'Quitar de favoritos' : 'Marcar como favorito'}
            aria-pressed={script.favorite}
          >
            <Icon name="star" />
          </button>
          <button className="btn btn-icon btn-ghost" onClick={copyAll} aria-label="Copiar guion" title="Copiar guion">
            <Icon name="copy" />
          </button>
          <button className="btn btn-icon btn-ghost" onClick={() => fileRef.current?.click()} aria-label="Importar TXT" title="Importar TXT">
            <Icon name="upload" />
          </button>
          <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={(e) => void onImport(e.target.files?.[0])} />
          <button className="btn btn-icon btn-ghost" onClick={onDuplicate} aria-label="Duplicar guion" title="Duplicar guion">
            <Icon name="plus" />
          </button>
          <button className="btn btn-icon btn-ghost danger" onClick={() => setConfirmDelete(true)} aria-label="Eliminar guion" title="Eliminar guion">
            <Icon name="trash" />
          </button>
        </div>
      </header>

      <input
        className="title-input"
        value={title}
        aria-label="Título del guion"
        placeholder="Título del guion"
        onChange={(e) => {
          titleRef.current = e.target.value;
          setTitle(e.target.value);
          scheduleSave();
        }}
      />

      <div className="editor-layout">
        <textarea
          className="editor-text"
          aria-label="Texto del guion"
          value={content}
          placeholder="Escribe o pega aquí el texto del guion. Los cambios se guardan automáticamente."
          spellCheck
          onChange={(e) => onContent(e.target.value)}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            const k = e.key.toLowerCase();
            if (k === 'z' && !e.shiftKey) {
              e.preventDefault();
              undo();
            } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
              e.preventDefault();
              redo();
            }
          }}
        />

        <aside className="editor-side card">
          <div className="side-stats">
            <Stat label="Palabras" value={stats.words} />
            <Stat label="Caracteres" value={stats.chars} />
            <Stat label="Sin espacios" value={stats.charsNoSpaces} />
            <Stat label="Lectura estimada" value={formatReading(stats.seconds)} />
          </div>
          <div className="side-actions">
            <Link to={`/teleprompter/${script.id}`} className="btn btn-primary">
              <Icon name="scroll" /> Usar en teleprompter
            </Link>
            <Link to={`/estudio?script=${script.id}`} className="btn">
              <Icon name="video" /> Grabar con este guion
            </Link>
          </div>
          <p className="muted small">El texto se guarda en este dispositivo. Usa Ctrl+Z y Ctrl+Y para deshacer y rehacer.</p>
        </aside>
      </div>

      {confirmDelete && (
        <Dialog
          title="Eliminar guion"
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </button>
              <button className="btn btn-danger" onClick={onDelete}>
                Eliminar
              </button>
            </>
          }
        >
          <p>¿Eliminar este guion? No se puede deshacer.</p>
        </Dialog>
      )}
    </div>
  );
}
