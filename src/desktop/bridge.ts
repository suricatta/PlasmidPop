import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';

import { type SeqDocument } from '@/core';
import { message } from '@/i18n/messages';
import { writeGenBank, writeSnapGene } from '@/io';
import { featureColor } from '@/view/featureColors';

export interface WorkspaceNode {
  readonly name: string;
  readonly path: string;
  readonly isDir: boolean;
  readonly ext: string;
  readonly children: readonly WorkspaceNode[];
}

const WORKSPACE_ROOT_KEY = 'plasmidpop.desktop.workspaceRoot';
const DOC_PATHS_KEY = 'plasmidpop.desktop.docPaths';

type Listener = () => void;
const listeners = new Set<Listener>();

let toastMessage: string | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function notify(): void {
  for (const fn of listeners) fn();
}

export function subscribeDesktop(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getDesktopToast(): string | null {
  return toastMessage;
}

export function showDesktopToast(msg: string, durationMs = 2600): void {
  toastMessage = msg;
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastMessage = null;
    toastTimer = null;
    notify();
  }, durationMs);
  notify();
}

/** True when running inside the Tauri desktop shell (false in plain browser / tests). */
export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function getSavedWorkspaceRoot(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_ROOT_KEY);
  } catch {
    return null;
  }
}

export function setSavedWorkspaceRoot(path: string | null): void {
  try {
    if (path === null) localStorage.removeItem(WORKSPACE_ROOT_KEY);
    else localStorage.setItem(WORKSPACE_ROOT_KEY, path);
  } catch {
    // Ignore storage quota errors
  }
  notify();
}

function loadDocPaths(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DOC_PATHS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object') {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
  } catch {
    // Ignore parse errors
  }
  return {};
}

let docPathsCache: Record<string, string> = loadDocPaths();

function persistDocPaths(): void {
  try {
    localStorage.setItem(DOC_PATHS_KEY, JSON.stringify(docPathsCache));
  } catch {
    // Ignore storage errors
  }
  notify();
}

export function getBoundPath(docId: string): string | null {
  return docPathsCache[docId] ?? null;
}

export function bindDocPath(docId: string, filePath: string): void {
  docPathsCache = { ...docPathsCache, [docId]: filePath };
  persistDocPaths();
}

export function unbindDocPath(docId: string): void {
  if (!(docId in docPathsCache)) return;
  const { [docId]: _removed, ...next } = docPathsCache;
  docPathsCache = next;
  persistDocPaths();
}

export function findDocIdByPath(filePath: string): string | null {
  const norm = filePath.toLowerCase();
  for (const [id, p] of Object.entries(docPathsCache)) {
    if (p.toLowerCase() === norm) return id;
  }
  return null;
}

export function updateBoundPathsForRename(oldPath: string, newPath: string): void {
  const oldLower = oldPath.toLowerCase();
  let changed = false;
  const next: Record<string, string> = {};
  for (const [id, p] of Object.entries(docPathsCache)) {
    const pLower = p.toLowerCase();
    if (pLower === oldLower) {
      next[id] = newPath;
      changed = true;
    } else if (pLower.startsWith(`${oldLower}\\`) || pLower.startsWith(`${oldLower}/`)) {
      next[id] = newPath + p.slice(oldPath.length);
      changed = true;
    } else {
      next[id] = p;
    }
  }
  if (changed) {
    docPathsCache = next;
    persistDocPaths();
  }
}

export function baseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] ?? filePath;
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
    title: message('Choose a local plasmid workspace folder'),
  });
  return typeof selected === 'string' ? selected : null;
}

export async function setBackendWorkspaceRoot(root: string): Promise<void> {
  await invoke('set_workspace_root', { root });
}

export async function listWorkspaceTree(root: string): Promise<WorkspaceNode[]> {
  return await invoke<WorkspaceNode[]>('list_workspace_tree', { root });
}

export async function readLocalFileBytes(path: string): Promise<Uint8Array> {
  const arr = await invoke<number[]>('read_local_file', { path });
  return new Uint8Array(arr);
}

export async function writeLocalFileAtomic(path: string, bytes: Uint8Array): Promise<void> {
  await invoke('write_local_file_atomic', { path, bytes: Array.from(bytes) });
}

export async function createWorkspaceFolder(parent: string, name: string): Promise<string> {
  return await invoke<string>('create_workspace_folder', { parent, name });
}

export async function renameWorkspaceEntry(path: string, newName: string): Promise<string> {
  return await invoke<string>('rename_workspace_entry', { path, newName });
}

export async function deleteWorkspaceEntry(path: string): Promise<void> {
  await invoke('delete_workspace_entry', { path });
}

export async function getCliOpenFiles(): Promise<string[]> {
  return await invoke<string[]>('get_cli_open_files');
}

function isSnapGenePath(filePath: string): boolean {
  return /\.(dna|rna|prot)$/i.test(filePath);
}

function isGenBankPath(filePath: string): boolean {
  return /\.(gb|gbk|genbank|gbff|gp|gpff|ape)$/i.test(filePath);
}

/**
 * Saves a document directly to disk in Tauri desktop mode.
 * If bound to a local .gb/.dna file and `forceDialog` is false, overwrites atomically.
 * Otherwise opens a native Save dialog (defaulting to current workspace root).
 * Returns the saved file name, or null if cancelled.
 */
export async function saveDocumentToLocalDisk(
  documentId: string,
  doc: SeqDocument,
  suggestedName: string,
  format: 'genbank' | 'snapgene' = 'genbank',
  forceDialog = false,
): Promise<string | null> {
  const bound = getBoundPath(documentId);
  const canOverwriteDirect =
    !forceDialog &&
    bound !== null &&
    ((format === 'genbank' && isGenBankPath(bound)) ||
      (format === 'snapgene' && isSnapGenePath(bound)));

  let targetPath: string | null = canOverwriteDirect ? bound : null;

  if (targetPath === null) {
    const workspaceRoot = getSavedWorkspaceRoot();
    const defaultPath =
      workspaceRoot !== null ? `${workspaceRoot}\\${suggestedName}` : suggestedName;
    const filters =
      format === 'snapgene'
        ? [{ name: 'SnapGene', extensions: [doc.isProtein ? 'prot' : 'dna'] }]
        : [{ name: 'GenBank', extensions: ['gb', 'gbk'] }];
    targetPath = await save({
      title: message('Save to a local folder'),
      defaultPath,
      filters,
    });
    if (targetPath === null) return null;
  }

  let bytes: Uint8Array;
  if (format === 'snapgene' || isSnapGenePath(targetPath)) {
    bytes = writeSnapGene(doc, { colorOf: featureColor }).bytes;
  } else {
    bytes = new TextEncoder().encode(writeGenBank(doc));
  }

  await writeLocalFileAtomic(targetPath, bytes);
  bindDocPath(documentId, targetPath);
  const fileName = baseName(targetPath);
  showDesktopToast(message('Saved: {0}', [fileName]));
  return fileName;
}
