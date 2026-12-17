import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { deleteScript, getAllScripts, putScript } from '../lib/db';
import { newId } from '../lib/text';
import type { Script } from '../types';
import { useToast } from './ToastContext';

type ScriptPatch = Partial<Pick<Script, 'title' | 'content' | 'favorite' | 'folder' | 'lastUsedAt'>>;

interface ScriptsApi {
  scripts: Script[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  getScript: (id: string) => Script | undefined;
  createScript: (data?: Partial<Pick<Script, 'title' | 'content' | 'folder'>>) => Promise<Script | null>;
  updateScript: (id: string, patch: ScriptPatch, touch?: boolean) => Promise<boolean>;
  deleteScript: (id: string) => Promise<boolean>;
  duplicateScript: (id: string) => Promise<Script | null>;
}

const ScriptsContext = createContext<ScriptsApi | null>(null);

export function ScriptsProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [scripts, setScripts] = useState<Script[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Copia síncrona de la lista para que las mutaciones consecutivas no pisen cambios. */
  const listRef = useRef<Script[]>([]);

  const commit = useCallback((next: Script[]) => {
    listRef.current = next;
    setScripts(next);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const all = await getAllScripts();
      all.sort((a, b) => b.updatedAt - a.updatedAt);
      commit(all);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los guiones.');
    } finally {
      setLoading(false);
    }
  }, [commit]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const persist = useCallback(
    async (script: Script): Promise<boolean> => {
      try {
        await putScript(script);
        return true;
      } catch (e) {
        toast.show(e instanceof Error ? e.message : 'No se pudo guardar el guion.', 'error');
        return false;
      }
    },
    [toast],
  );

  const getScript = useCallback((id: string) => listRef.current.find((s) => s.id === id), []);

  const createScript = useCallback<ScriptsApi['createScript']>(
    async (data = {}) => {
      const now = Date.now();
      const script: Script = {
        id: newId('scr'),
        title: data.title?.trim() || 'Nuevo guion',
        content: data.content ?? '',
        folder: data.folder ?? '',
        favorite: false,
        createdAt: now,
        updatedAt: now,
      };
      if (!(await persist(script))) return null;
      commit([script, ...listRef.current]);
      return script;
    },
    [commit, persist],
  );

  const updateScript = useCallback<ScriptsApi['updateScript']>(
    async (id, patch, touch = true) => {
      const current = listRef.current.find((s) => s.id === id);
      if (!current) return false;
      const updated: Script = { ...current, ...patch, updatedAt: touch ? Date.now() : current.updatedAt };
      commit(listRef.current.map((s) => (s.id === id ? updated : s)).sort((a, b) => b.updatedAt - a.updatedAt));
      return persist(updated);
    },
    [commit, persist],
  );

  const deleteScriptFn = useCallback<ScriptsApi['deleteScript']>(
    async (id) => {
      try {
        await deleteScript(id);
      } catch (e) {
        toast.show(e instanceof Error ? e.message : 'No se pudo eliminar el guion.', 'error');
        return false;
      }
      commit(listRef.current.filter((s) => s.id !== id));
      return true;
    },
    [commit, toast],
  );

  const duplicateScript = useCallback<ScriptsApi['duplicateScript']>(
    async (id) => {
      const src = listRef.current.find((s) => s.id === id);
      if (!src) return null;
      return createScript({ title: `${src.title} (copia)`, content: src.content, folder: src.folder });
    },
    [createScript],
  );

  const api = useMemo<ScriptsApi>(
    () => ({
      scripts,
      loading,
      error,
      reload,
      getScript,
      createScript,
      updateScript,
      deleteScript: deleteScriptFn,
      duplicateScript,
    }),
    [scripts, loading, error, reload, getScript, createScript, updateScript, deleteScriptFn, duplicateScript],
  );

  return <ScriptsContext.Provider value={api}>{children}</ScriptsContext.Provider>;
}

export function useScripts(): ScriptsApi {
  const ctx = useContext(ScriptsContext);
  if (!ctx) throw new Error('useScripts debe usarse dentro de ScriptsProvider');
  return ctx;
}
