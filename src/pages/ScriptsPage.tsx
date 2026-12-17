import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { Dialog, Empty, Field } from '../components/ui';
import { excerpt, formatDate, formatReading, countWords, readingSeconds, titleFromFilename } from '../lib/text';
import { useScripts } from '../state/ScriptsContext';
import { useToast } from '../state/ToastContext';
import type { Script } from '../types';

type SortKey = 'modified' | 'name' | 'created' | 'favorites';

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'modified', label: 'Modificación reciente' },
  { value: 'name', label: 'Nombre (A–Z)' },
  { value: 'created', label: 'Creación reciente' },
  { value: 'favorites', label: 'Favoritos primero' },
];

export default function ScriptsPage() {
  const { scripts, loading, error, reload, createScript, updateScript, deleteScript, duplicateScript } = useScripts();
  const navigate = useNavigate();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('modified');
  const [folder, setFolder] = useState<string>('');
  const [renaming, setRenaming] = useState<Script | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleting, setDeleting] = useState<Script | null>(null);
  const [moving, setMoving] = useState<Script | null>(null);
  const [folderValue, setFolderValue] = useState('');

  const folders = useMemo(() => [...new Set(scripts.map((s) => s.folder).filter(Boolean))].sort(), [scripts]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = scripts.filter(
      (s) =>
        (!folder || s.folder === folder) &&
        (!q || s.title.toLowerCase().includes(q) || s.content.toLowerCase().includes(q)),
    );
    switch (sort) {
      case 'name':
        return list.sort((a, b) => a.title.localeCompare(b.title, 'es'));
      case 'created':
        return list.sort((a, b) => b.createdAt - a.createdAt);
      case 'favorites':
        return list.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt);
      default:
        return list.sort((a, b) => b.updatedAt - a.updatedAt);
    }
  }, [scripts, query, sort, folder]);

  async function onCreate() {
    const s = await createScript();
    if (s) navigate(`/editor/${s.id}`);
  }

  async function onImport(files: FileList | null) {
    if (!files?.length) return;
    let created = 0;
    for (const file of Array.from(files)) {
      if (!/\.txt$/i.test(file.name) && file.type !== 'text/plain') {
        toast.show(`“${file.name}” no es un archivo TXT.`, 'error');
        continue;
      }
      const text = await file.text();
      const s = await createScript({ title: titleFromFilename(file.name), content: text.replace(/\r\n/g, '\n') });
      if (s) created++;
    }
    if (created) toast.show(`${created} guion(es) importado(s).`, 'success');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function submitRename() {
    if (!renaming) return;
    const title = renameValue.trim();
    if (!title) return;
    await updateScript(renaming.id, { title });
    setRenaming(null);
  }

  async function submitMove() {
    if (!moving) return;
    await updateScript(moving.id, { folder: folderValue.trim() });
    setMoving(null);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const ok = await deleteScript(deleting.id);
    if (ok) toast.show('Guion eliminado.', 'success');
    setDeleting(null);
  }

  if (error) {
    return (
      <div className="page">
        <div className="card error-card">
          <h2>No se pudieron cargar los guiones</h2>
          <p className="muted">{error}</p>
          <button className="btn btn-primary" onClick={() => void reload()}>
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Mis guiones</h1>
          <p className="muted">{scripts.length} guion(es) guardados en este dispositivo</p>
        </div>
        <div className="head-actions">
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" /> Importar TXT
          </button>
          <button className="btn btn-primary" onClick={onCreate}>
            <Icon name="plus" /> Nuevo guion
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,text/plain"
            multiple
            hidden
            onChange={(e) => void onImport(e.target.files)}
          />
        </div>
      </header>

      <div className="toolbar">
        <label className="search">
          <Icon name="search" size={18} />
          <input
            className="input"
            placeholder="Buscar por título o contenido"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar guiones"
          />
        </label>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar">
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {folders.length > 0 && (
        <div className="chips" role="tablist" aria-label="Carpetas">
          <button className={`chip ${folder === '' ? 'active' : ''}`} onClick={() => setFolder('')}>
            Todos
          </button>
          {folders.map((f) => (
            <button key={f} className={`chip ${folder === f ? 'active' : ''}`} onClick={() => setFolder(f)}>
              <Icon name="folder" size={14} /> {f}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <p className="muted">Cargando guiones…</p>
      ) : visible.length === 0 ? (
        <Empty icon="doc" title={scripts.length ? 'Sin resultados' : 'Sin guiones todavía'}>
          {scripts.length ? 'Prueba con otra búsqueda o carpeta.' : 'Crea un guion o importa uno desde un archivo TXT.'}
        </Empty>
      ) : (
        <ul className="script-grid">
          {visible.map((s) => {
            const words = countWords(s.content);
            return (
              <li key={s.id} className="card script-card">
                <div className="script-card-head">
                  <Link to={`/editor/${s.id}`} className="script-title">
                    {s.title}
                  </Link>
                  <button
                    className={`btn btn-icon btn-ghost ${s.favorite ? 'fav' : ''}`}
                    aria-label={s.favorite ? 'Quitar de favoritos' : 'Marcar como favorito'}
                    aria-pressed={s.favorite}
                    onClick={() => updateScript(s.id, { favorite: !s.favorite }, false)}
                  >
                    <Icon name="star" />
                  </button>
                </div>
                <p className="muted small excerpt">{excerpt(s.content) || 'Guion vacío'}</p>
                <p className="muted small">
                  {words} palabras · {formatReading(readingSeconds(s.content))} · {formatDate(s.updatedAt)}
                  {s.folder && <> · {s.folder}</>}
                </p>
                <div className="script-actions">
                  <Link to={`/editor/${s.id}`} className="btn btn-sm">
                    <Icon name="edit" size={16} /> Editar
                  </Link>
                  <Link to={`/teleprompter/${s.id}`} className="btn btn-sm">
                    <Icon name="scroll" size={16} /> Leer
                  </Link>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setRenaming(s);
                      setRenameValue(s.title);
                    }}
                  >
                    Renombrar
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => {
                      setMoving(s);
                      setFolderValue(s.folder);
                    }}
                  >
                    Carpeta
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={async () => {
                      const copy = await duplicateScript(s.id);
                      if (copy) toast.show('Guion duplicado.', 'success');
                    }}
                  >
                    <Icon name="copy" size={16} /> Duplicar
                  </button>
                  <button className="btn btn-sm btn-ghost danger" onClick={() => setDeleting(s)}>
                    <Icon name="trash" size={16} /> Eliminar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {renaming && (
        <Dialog
          title="Renombrar guion"
          onClose={() => setRenaming(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setRenaming(null)}>
                Cancelar
              </button>
              <button className="btn btn-primary" onClick={submitRename}>
                Guardar
              </button>
            </>
          }
        >
          <Field label="Nombre">
            <input
              className="input"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void submitRename()}
            />
          </Field>
        </Dialog>
      )}

      {moving && (
        <Dialog
          title="Organizar en carpeta"
          onClose={() => setMoving(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setMoving(null)}>
                Cancelar
              </button>
              <button className="btn btn-primary" onClick={submitMove}>
                Aplicar
              </button>
            </>
          }
        >
          <Field label="Nombre de carpeta" hint="Déjalo vacío para quitarlo de una carpeta">
            <input
              className="input"
              autoFocus
              list="folder-options"
              value={folderValue}
              onChange={(e) => setFolderValue(e.target.value)}
            />
          </Field>
          <datalist id="folder-options">
            {folders.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </Dialog>
      )}

      {deleting && (
        <Dialog
          title="Eliminar guion"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setDeleting(null)}>
                Cancelar
              </button>
              <button className="btn btn-danger" onClick={confirmDelete}>
                Eliminar
              </button>
            </>
          }
        >
          <p>
            ¿Eliminar “{deleting.title}”? Esta acción no se puede deshacer. Las grabaciones que hayas hecho con este guion no se borran.
          </p>
        </Dialog>
      )}
    </div>
  );
}
