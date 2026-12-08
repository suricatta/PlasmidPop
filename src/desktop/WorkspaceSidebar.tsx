import { type ReactElement, useCallback, useEffect, useMemo, useState } from 'react';

import { openFile } from '@/app/openFile';
import { fileNameFor } from '@/app/saveFile';
import { editorStore } from '@/app/state/editorStore';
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
import './workspace.css';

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
  const { documentId, documents, history } = useEditorState();
  const [collapsed, setCollapsed] = useState(false);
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

  // Ctrl+B toggles the local workspace sidebar
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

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
    const name = window.prompt('新建子文件夹名称：');
    if (name === null || name.trim() === '') return;
    try {
      await createWorkspaceFolder(root, name.trim());
      await refreshTree(root);
      showDesktopToast(`已新建文件夹：${name.trim()}`);
    } catch (e: unknown) {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    }
  };

  const handleRename = async (node: WorkspaceNode): Promise<void> => {
    const nextName = window.prompt('重命名为：', node.name);
    if (nextName === null || nextName.trim() === '' || nextName.trim() === node.name) return;
    try {
      const newPath = await renameWorkspaceEntry(node.path, nextName.trim());
      updateBoundPathsForRename(node.path, newPath);
      await refreshTree(root);
      showDesktopToast(`已重命名为：${nextName.trim()}`);
    } catch (e: unknown) {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDelete = async (node: WorkspaceNode): Promise<void> => {
    const ok = window.confirm(`确定将“${node.name}”移到系统回收站吗？`);
    if (!ok) return;
    try {
      await deleteWorkspaceEntry(node.path);
      await refreshTree(root);
      showDesktopToast(`已移入回收站：${node.name}`);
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
                  data-tip="重命名"
                  onClick={() => {
                    void handleRename(node);
                  }}
                >
                  ✎
                </button>
                <button
                  type="button"
                  data-tip="移入回收站"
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
              data-tip="重命名"
              onClick={() => {
                void handleRename(node);
              }}
            >
              ✎
            </button>
            <button
              type="button"
              data-tip="移入回收站"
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

  if (collapsed) {
    return (
      <aside className="desktop-ws desktop-ws--collapsed" aria-label="本地工作区">
        <button
          type="button"
          className="desktop-ws__expand"
          data-tip="展开本地工作区 (Ctrl+B)"
          onClick={() => {
            setCollapsed(false);
          }}
        >
          ▸
        </button>
        {toast !== null && <div className="desktop-toast">{toast}</div>}
      </aside>
    );
  }

  return (
    <aside className="desktop-ws" aria-label="本地工作区">
      <div className="desktop-ws__header">
        <span className="desktop-ws__title" data-tip={root ?? '未选择工作区'}>
          {root !== null ? baseName(root) : '本地工作区'}
        </span>
        <div className="desktop-ws__btns">
          <button
            type="button"
            data-tip="选择本地文件夹"
            onClick={() => {
              void handleChooseFolder();
            }}
          >
            打开
          </button>
          {root !== null && (
            <>
              <button
                type="button"
                data-tip="新建子文件夹"
                onClick={() => {
                  void handleNewFolder();
                }}
              >
                +目录
              </button>
              <button
                type="button"
                data-tip="刷新目录"
                onClick={() => {
                  void refreshTree(root);
                }}
              >
                ↻
              </button>
            </>
          )}
          <button
            type="button"
            data-tip="收起侧边栏 (Ctrl+B)"
            onClick={() => {
              setCollapsed(true);
            }}
          >
            ◂
          </button>
        </div>
      </div>

      {root === null ? (
        <div className="desktop-ws__empty">
          <p>选择一个本地文件夹作为质粒库（如 Benchling 导出的 .gb 目录或同步盘目录）。</p>
          <button
            type="button"
            className="desktop-ws__primary"
            onClick={() => {
              void handleChooseFolder();
            }}
          >
            选择质粒文件夹…
          </button>
        </div>
      ) : (
        <>
          <div className="desktop-ws__search">
            <input
              type="search"
              placeholder="搜索质粒 / 序列文件…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
            />
          </div>

          <div className="desktop-ws__tree">
            {loading && <p className="desktop-ws__hint">正在扫描…</p>}
            {error !== null && <p className="desktop-ws__error">{error}</p>}
            {!loading && error === null && filteredTree.length === 0 && (
              <p className="desktop-ws__hint">
                {query.trim() ? '没有匹配的文件' : '此目录暂无 .gb / .dna / .fasta / .ab1 文件'}
              </p>
            )}
            {renderNodes(filteredTree, 0)}
          </div>
        </>
      )}

      <div className="desktop-ws__footer">
        {documentId !== null ? (
          <>
            <div className="desktop-ws__bound" data-tip={activeBoundPath ?? '尚未绑定本地文件路径'}>
              {activeBoundPath !== null
                ? `直存：${baseName(activeBoundPath)}`
                : '未绑定硬盘路径（Ctrl+S 选择位置）'}
            </div>
            <button
              type="button"
              className="desktop-ws__saveas"
              onClick={() => {
                void handleSaveAs();
              }}
            >
              另存为…
            </button>
          </>
        ) : (
          <div className="desktop-ws__bound">Ctrl+S 直接保存到本地硬盘</div>
        )}
      </div>

      {toast !== null && (
        <div className="desktop-toast" role="status">
          {toast}
        </div>
      )}
    </aside>
  );
}
