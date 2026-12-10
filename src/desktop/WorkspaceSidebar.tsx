import { useLanguage } from '@/i18n/language';
import { message } from '@/i18n/messages';
import {
  type ReactElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { SPLITTER_SIZE, Splitter } from '@/app/components/Splitter';
import { openFile } from '@/app/openFile';
import { fileNameFor } from '@/app/saveFile';
import { editorStore } from '@/app/state/editorStore';
import { MIN_EDITOR_PX } from '@/app/state/layout';
import { useEditorState } from '@/app/state/useEditorStore';

import {
  type WorkspaceNode,
  baseName,
  bindDocPath,
  createWorkspaceFolder,
  deleteWorkspaceEntry,
  findDocIdByPath,
  getBoundPath,
  getCliOpenFiles,
  getDesktopToast,
  getSavedWorkspaceRoot,
  isTauriDesktop,
  listWorkspaceTree,
  pickWorkspaceFolder,
  readLocalFileBytes,
  renameWorkspaceEntry,
  saveDocumentToLocalDisk,
  setBackendWorkspaceRoot,
  setSavedWorkspaceRoot,
  showDesktopToast,
  subscribeDesktop,
  updateBoundPathsForRename,
} from './bridge';
import { SequenceEntryMenu } from './SequenceEntryMenu';
import './workspace.css';

const COLLAPSED_KEY = 'plasmidpop.desktop.workspace.collapsed';
const WIDTH_KEY = 'plasmidpop.desktop.workspace.width';
const DEFAULT_WIDTH = 250;
const MIN_WIDTH = 180;
const MAX_WIDTH = 480;
const COMPACT_WIDTH = 72;

function subscribeToViewport(callback: () => void): () => void {
  window.addEventListener('resize', callback);
  return () => {
    window.removeEventListener('resize', callback);
  };
}

function getViewportWidth(): number {
  return window.innerWidth;
}

function readWorkspacePreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveWorkspacePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The sidebar still works for this session if storage is unavailable.
  }
}

function filterTree(nodes: readonly WorkspaceNode[], query: string): WorkspaceNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...nodes];
  const out: WorkspaceNode[] = [];
  for (const node of nodes) {
    if (node.isDir) {
      const children = filterTree(node.children, q);
      if (children.length > 0 || node.name.toLowerCase().includes(q)) {
        out.push({ ...node, children });
      }
    } else if (node.name.toLowerCase().includes(q)) {
      out.push(node);
    }
  }
  return out;
}

function extBadge(ext: string): string {
  switch (ext) {
    case 'gb':
    case 'gbk':
    case 'genbank':
    case 'gbff':
    case 'ape':
      return 'GB';
    case 'dna':
    case 'rna':
    case 'prot':
      return 'DNA';
    case 'fa':
    case 'fasta':
    case 'fna':
    case 'faa':
      return 'FA';
    case 'ab1':
    case 'abi':
      return 'AB1';
    case 'fastq':
    case 'fq':
      return 'FQ';
    case 'zip':
      return 'ZIP';
    default:
      return ext.toUpperCase().slice(0, 3) || 'SEQ';
  }
}

export function WorkspaceSidebar(): ReactElement | null {
  if (!isTauriDesktop()) return null;
  return <WorkspaceSidebarInner />;
}

function WorkspaceSidebarInner(): ReactElement {
  useLanguage();
  const { documentId, documents, history } = useEditorState();
  const [collapsed, setCollapsed] = useState(
    () => readWorkspacePreference(COLLAPSED_KEY) === 'true',
  );
  const [preferredWidth, setPreferredWidth] = useState(() => {
    const saved = Number(readWorkspacePreference(WIDTH_KEY) ?? DEFAULT_WIDTH);
    if (!Number.isFinite(saved) || saved < MIN_WIDTH || saved > MAX_WIDTH) return DEFAULT_WIDTH;
    return Math.round(saved);
  });
  const viewport = useSyncExternalStore(subscribeToViewport, getViewportWidth);
  // The desktop shell fills the viewport. Keep at least two thirds of the
  // window for the app (and its own panes), with an editor floor where possible.
  const room = viewport - SPLITTER_SIZE - Math.max(MIN_EDITOR_PX, Math.ceil((viewport * 2) / 3));
  const maxWidth = Math.max(COMPACT_WIDTH, Math.min(MAX_WIDTH, room));
  const minWidth = Math.min(MIN_WIDTH, maxWidth);
  const width = Math.min(maxWidth, Math.max(minWidth, preferredWidth));
  const panelId = useId();
  const sidebarId = `${panelId}-sidebar`;
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [root, setRoot] = useState<string | null>(() => getSavedWorkspaceRoot());
  const [tree, setTree] = useState<WorkspaceNode[]>([]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const toast = getDesktopToast();
  const activeBoundPath = documentId !== null ? getBoundPath(documentId) : null;

  useEffect(() => {
    return subscribeDesktop(() => {
      setTick((t) => t + 1);
    });
  }, []);

  const refreshTree = useCallback(async (dir: string | null) => {
    if (dir === null) {
      setTree([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await setBackendWorkspaceRoot(dir);
      const nodes = await listWorkspaceTree(dir);
      setTree(nodes);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => refreshTree(root));
  }, [root, refreshTree]);

  const toggleSidebar = useCallback(() => {
    const active = document.activeElement;
    if (
      panelRef.current?.contains(active) === true ||
      active?.getAttribute('aria-controls') === sidebarId
    ) {
      toggleRef.current?.focus();
    }
    setCollapsed((c) => !c);
  }, [sidebarId]);

  useEffect(() => {
    saveWorkspacePreference(COLLAPSED_KEY, String(collapsed));
  }, [collapsed]);

  useEffect(() => {
    saveWorkspacePreference(WIDTH_KEY, String(preferredWidth));
  }, [preferredWidth]);

  // Ctrl+B (or Cmd+B) toggles the local workspace sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (
        !e.defaultPrevented &&
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'b'
      ) {
        e.preventDefault();
        if (!e.repeat) toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [toggleSidebar]);

  const openPath = useCallback(
    async (filePath: string) => {
      const existingId = findDocIdByPath(filePath);
      if (existingId !== null && documents.some((d) => d.documentId === existingId)) {
        editorStore.activateDocument(existingId);
        return;
      }
      try {
        const bytes = await readLocalFileBytes(filePath);
        const name = baseName(filePath);
        const file = new File([bytes.buffer as ArrayBuffer], name);
        const id = await openFile(file, { askTopology: true });
        if (id !== null) {
          bindDocPath(id, filePath);
        }
      } catch (e: unknown) {
        editorStore.fail(e instanceof Error ? e.message : String(e));
      }
    },
    [documents],
  );

  // Open any sequence files passed on the Windows command line (double-click association)
  useEffect(() => {
    void (async () => {
      try {
        const cliFiles = await getCliOpenFiles();
        for (const f of cliFiles) {
          await openPath(f);
        }
      } catch {
        // Ignore CLI probe errors
      }
    })();
    // Run once on startup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChooseFolder = async (): Promise<void> => {
    const picked = await pickWorkspaceFolder();
    if (picked !== null) {
      setSavedWorkspaceRoot(picked);
      setRoot(picked);
      setExpanded(new Set());
    }
  };

  const handleNewFolder = async (): Promise<void> => {
    if (root === null) return;
    const name = window.prompt(message('New subfolder name:'));
    if (name === null || name.trim() === '') return;
    try {
      await createWorkspaceFolder(root, name.trim());
      await refreshTree(root);
      showDesktopToast(message('Created folder: {0}', [name.trim()]));
    } catch (e: unknown) {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    }
  };

  const handleRename = async (node: WorkspaceNode): Promise<void> => {
    const nextName = window.prompt(message('Rename to:'), node.name);
    if (nextName === null || nextName.trim() === '' || nextName.trim() === node.name) return;
    try {
      const newPath = await renameWorkspaceEntry(node.path, nextName.trim());
      updateBoundPathsForRename(node.path, newPath);
      await refreshTree(root);
      showDesktopToast(message('Renamed to: {0}', [nextName.trim()]));
    } catch (e: unknown) {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDelete = async (node: WorkspaceNode): Promise<void> => {
    const ok = window.confirm(message('Move “{0}” to the Recycle Bin?', [node.name]));
    if (!ok) return;
    try {
      await deleteWorkspaceEntry(node.path);
      await refreshTree(root);
      showDesktopToast(message('Moved to Recycle Bin: {0}', [node.name]));
    } catch (e: unknown) {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    }
  };

  const handleSaveAs = async (): Promise<void> => {
    if (documentId === null || history === null) return;
    const doc = history.present;
    const suggested = fileNameFor(doc, 'genbank');
    const saved = await saveDocumentToLocalDisk(documentId, doc, suggested, 'genbank', true);
    if (saved !== null) {
      editorStore.markDownloaded(documentId, saved);
      await refreshTree(root);
    }
  };

  const toggleDir = (path: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const filteredTree = useMemo(() => filterTree(tree, query), [tree, query]);

  const renderNodes = (nodes: readonly WorkspaceNode[], depth: number): ReactElement[] =>
    nodes.map((node) => {
      if (node.isDir) {
        const isOpen = query.trim().length > 0 || expanded.has(node.path);
        return (
          <div key={node.path}>
            <div
              className="desktop-tree__row desktop-tree__row--dir"
              style={{ paddingLeft: `${8 + depth * 14}px` }}
            >
              <button
                type="button"
                className="desktop-tree__main"
                onClick={() => {
                  toggleDir(node.path);
                }}
                data-tip={node.path}
              >
                <span className="desktop-tree__chevron">{isOpen ? '▾' : '▸'}</span>
                <span className="desktop-tree__name">{node.name}</span>
              </button>
              <span className="desktop-tree__actions">
                <button
                  type="button"
                  data-tip={message('Rename')}
                  onClick={() => {
                    void handleRename(node);
                  }}
                >
                  ✎
                </button>
                <button
                  type="button"
                  data-tip={message('Move to Recycle Bin')}
                  onClick={() => {
                    void handleDelete(node);
                  }}
                >
                  ×
                </button>
              </span>
            </div>
            {isOpen && node.children.length > 0 && renderNodes(node.children, depth + 1)}
          </div>
        );
      }

      const isActive =
        activeBoundPath !== null && activeBoundPath.toLowerCase() === node.path.toLowerCase();
      return (
        <div
          key={node.path}
          className={`desktop-tree__row${isActive ? ' desktop-tree__row--active' : ''}`}
          style={{ paddingLeft: `${12 + depth * 14}px` }}
        >
          <button
            type="button"
            className="desktop-tree__main"
            onClick={() => {
              void openPath(node.path);
            }}
            data-tip={node.path}
          >
            <span className={`desktop-tree__badge desktop-tree__badge--${node.ext}`}>
              {extBadge(node.ext)}
            </span>
            <span className="desktop-tree__name">{node.name}</span>
          </button>
          <span className="desktop-tree__actions">
            <button
              type="button"
              data-tip={message('Rename')}
              onClick={() => {
                void handleRename(node);
              }}
            >
              ✎
            </button>
            <button
              type="button"
              data-tip={message('Move to Recycle Bin')}
              onClick={() => {
                void handleDelete(node);
              }}
            >
              ×
            </button>
          </span>
        </div>
      );
    });

  const files = (
    <button
      type="button"
      className="desktop-ws__files"
      aria-haspopup="dialog"
      aria-label={message('File library')}
      data-tip={message('Browse files stored in {0}', [__DESKTOP_PRODUCT_NAME__])}
      onClick={() => {
        editorStore.showFileLibrary(true);
      }}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor">
        <path d="M3 4h5l2 2h7v10H3zM3 9h14" />
      </svg>
      {!collapsed && <span>{message('File library')}</span>}
    </button>
  );

  return (
    <>
      <aside
        id={sidebarId}
        className={`desktop-ws${collapsed ? ' desktop-ws--collapsed' : ''}`}
        aria-label={message('Local workspace')}
        style={collapsed ? undefined : { width }}
      >
        <div className="desktop-ws__nav">
          <button
            ref={toggleRef}
            type="button"
            className="desktop-ws__toggle"
            aria-label={message(collapsed ? 'Expand local workspace' : 'Collapse local workspace')}
            aria-expanded={!collapsed}
            aria-controls={panelId}
            aria-keyshortcuts="Control+B Meta+B"
            data-tip={message(
              collapsed ? 'Expand local workspace (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)',
            )}
            onClick={toggleSidebar}
          >
            {collapsed ? '▸' : '◂'}
          </button>
          {files}
        </div>
        <SequenceEntryMenu collapsed={collapsed} />
        <div className="desktop-ws__panel" id={panelId} ref={panelRef} hidden={collapsed}>
          {!collapsed && (
            <>
              <div className="desktop-ws__header">
                <span
                  className="desktop-ws__title"
                  data-tip={root ?? message('No workspace selected')}
                >
                  {root !== null ? baseName(root) : message('Local workspace')}
                </span>
                <div className="desktop-ws__btns">
                  <button
                    type="button"
                    onClick={() => {
                      void handleChooseFolder();
                    }}
                  >
                    {message('Open workspace folder…')}
                  </button>
                  {root !== null && (
                    <>
                      <button
                        type="button"
                        data-tip={message('New subfolder')}
                        onClick={() => {
                          void handleNewFolder();
                        }}
                      >
                        {message('+ Folder')}
                      </button>
                      <button
                        type="button"
                        data-tip={message('Refresh folder')}
                        onClick={() => {
                          void refreshTree(root);
                        }}
                      >
                        ↻
                      </button>
                    </>
                  )}
                </div>
              </div>

              {root === null ? (
                <div className="desktop-ws__empty">
                  <p>
                    {message(
                      'Choose a local folder as your plasmid library (for example, a Benchling export folder or a synced folder).',
                    )}
                  </p>
                </div>
              ) : (
                <>
                  <div className="desktop-ws__search">
                    <input
                      type="search"
                      placeholder={message('Search plasmids or sequence files…')}
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                      }}
                    />
                  </div>

                  <div className="desktop-ws__tree">
                    {loading && <p className="desktop-ws__hint">{message('Scanning…')}</p>}
                    {error !== null && <p className="desktop-ws__error">{error}</p>}
                    {!loading && error === null && filteredTree.length === 0 && (
                      <p className="desktop-ws__hint">
                        {query.trim()
                          ? message('No matching files')
                          : message('No .gb, .dna, .fasta or .ab1 files in this folder')}
                      </p>
                    )}
                    {renderNodes(filteredTree, 0)}
                  </div>
                </>
              )}

              <div className="desktop-ws__footer">
                {documentId !== null ? (
                  <>
                    <div
                      className="desktop-ws__bound"
                      data-tip={activeBoundPath ?? message('Not linked to a local file')}
                    >
                      {activeBoundPath !== null
                        ? message('Linked file: {0}', [baseName(activeBoundPath)])
                        : message('No local path (Ctrl+S to choose a location)')}
                    </div>
                    <button
                      type="button"
                      className="desktop-ws__saveas"
                      onClick={() => {
                        void handleSaveAs();
                      }}
                    >
                      {message('Save as…')}
                    </button>
                  </>
                ) : (
                  <div className="desktop-ws__bound">
                    {message('Ctrl+S saves directly to your disk')}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {toast !== null && (
          <div className="desktop-toast" role="status">
            {toast}
          </div>
        )}
      </aside>
      {!collapsed && minWidth < maxWidth && (
        <Splitter
          axis="x"
          label={message('Resize the local workspace')}
          controls={sidebarId}
          minBefore={minWidth}
          minAfter={viewport - SPLITTER_SIZE - maxWidth}
          min={minWidth}
          max={maxWidth}
          value={width}
          valueText={message('Local workspace width: {0} pixels', [width])}
          onMove={(before) => {
            const next = Math.min(maxWidth, Math.max(minWidth, Math.round(before)));
            // A move against the current viewport limit is not a new preference.
            if (next !== width) setPreferredWidth(next);
          }}
          onReset={() => {
            setPreferredWidth(DEFAULT_WIDTH);
          }}
        />
      )}
    </>
  );
}
