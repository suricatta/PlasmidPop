import { useCallback, useEffect, useRef, useState } from 'react';

import {
  type DocumentSummary,
  RECENT_FILES_LIMIT,
  SCRATCH_LIFETIME_DAYS,
  expiringScratch,
  groupByParent,
} from '@/storage';
import { message } from '@/i18n/messages';
import { isTauriDesktop } from '@/desktop/bridge';

import { analytics } from '../analytics';
import { EXAMPLES } from '../examples';
import { openGuide } from '../help/openGuide';
import { openExample, openPastedText } from '../openFile';
import { editorStore } from '../state/editorStore';
import { persistence } from '../state/persistence';
import { useEditorState } from '../state/useEditorStore';
import { BrowseFilesDialog, type TagActions, type SelectionActions } from './BrowseFilesDialog';
import { StoragePanel } from './StoragePanel';
import { StoredList } from './StoredRow';
import { useMediaQuery } from './useMediaQuery';

const REPOSITORY_URL = 'https://github.com/BooneAndrewsLab/PlasmidPop';

function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target.isContentEditable)
  );
}

export function EmptyState({ dialogOnly = false }: { readonly dialogOnly?: boolean } = {}) {
  const desktop = isTauriDesktop();
  const example = EXAMPLES[0];
  // A touch screen has nothing to drag a file from, so the lead names no drop.
  const touch = useMediaQuery('(pointer: coarse)');
  const [recent, setRecent] = useState<DocumentSummary[] | null>(null);
  // When the listing was read, which the notice about documents going soon is judged by.
  const [listedAt, setListedAt] = useState(() => Date.now());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const { documents, removalNotices, fileLibraryDialog } = useEditorState();
  const fromSidebar = desktop && fileLibraryDialog;
  const closeBrowser = useCallback(() => {
    setBrowsing(false);
    if (fromSidebar) editorStore.showFileLibrary(false);
  }, [fromSidebar]);
  const openIds = new Set(documents.map((d) => d.documentId));

  // A listing that resolves after unmount is dropped: setting state then
  // reaches React after the page (or a test's jsdom) is gone.
  const mounted = useRef(true);

  const refresh = (): void => {
    persistence
      .listStored()
      .then((list) => {
        if (!mounted.current) return;
        setListedAt(Date.now());
        setRecent(list);
      })
      .catch(() => {
        if (mounted.current) setRecent([]);
      });
  };

  useEffect(() => {
    mounted.current = true;
    // Scratch documents past their time go as the page loads, before it lists
    // them (item 110); a failure only leaves them for the next load.
    void persistence
      .pruneScratch()
      .catch(() => 0)
      .then(refresh);
    return () => {
      mounted.current = false;
    };
  }, []);

  // The listing follows the Undo toasts: documents are hidden while theirs is
  // up and listed again when Undo brings them back or the hold ends.
  const noticed = useRef(removalNotices);
  useEffect(() => {
    if (noticed.current === removalNotices) return;
    noticed.current = removalNotices;
    refresh();
  }, [removalNotices]);

  // Ctrl+V with nothing open: a record or bare bases pasted anywhere becomes a document.
  useEffect(() => {
    if (dialogOnly) return;
    const onPaste = (e: ClipboardEvent): void => {
      if (isTextField(e.target)) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text.trim() === '') return;
      e.preventDefault();
      openPastedText(text);
    };
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('paste', onPaste);
    };
  }, [dialogOnly]);

  const report = (p: Promise<unknown>): void => {
    p.then(refresh).catch((e: unknown) => {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    });
  };

  const kept = (recent ?? []).filter((d) => d.kind === 'file');
  const unkept = (recent ?? []).filter((d) => d.kind === 'scratch');
  const shown = kept.slice(0, RECENT_FILES_LIMIT);
  const expiring = expiringScratch(unkept, listedAt, openIds);

  const open = (id: string): void => {
    if (fromSidebar) closeBrowser();
    persistence.openStored(id).catch((e: unknown) => {
      editorStore.fail(e instanceof Error ? e.message : String(e));
    });
  };

  // Remove holds the documents for a few seconds with an Undo (item 111).
  const remove = (docs: readonly DocumentSummary[]): void => {
    const only = docs[0];
    const message =
      docs.length === 1 && only !== undefined
        ? `Removed "${only.name}".`
        : `Removed ${docs.length.toLocaleString()} documents.`;
    report(
      persistence.removeStoredWithUndo(
        docs.map((d) => d.id),
        message,
      ),
    );
  };

  // The tag changes hold an Undo beside Remove's (#491).
  const tagActions: TagActions = {
    onAddTag: (docs, tag) => {
      const only = docs[0];
      // Counts the documents the tag really went on, not those selected.
      const message = (changed: number): string =>
        docs.length === 1 && only !== undefined
          ? `Tagged "${only.name}" "${tag}".`
          : `Tagged ${changed.toLocaleString()} ${changed === 1 ? 'document' : 'documents'} "${tag}".`;
      report(
        persistence.tagStored(
          docs.map((d) => d.id),
          tag,
          message,
        ),
      );
    },
    onRemoveTag: (docs, tag) => {
      const only = docs[0];
      // Counts the documents that carried the tag, not those selected.
      const message = (changed: number): string =>
        docs.length === 1 && only !== undefined
          ? `Took "${tag}" off "${only.name}".`
          : `Took "${tag}" off ${changed.toLocaleString()} ${changed === 1 ? 'document' : 'documents'}.`;
      report(
        persistence.untagStored(
          docs.map((d) => d.id),
          tag,
          message,
        ),
      );
    },
    onRenameTag: (from, to) => {
      report(persistence.renameTag(from, to));
    },
    onDeleteTag: (name, count) => {
      report(
        persistence.deleteTag(
          name,
          `Deleted tag "${name}": ${count.toLocaleString()} ${count === 1 ? 'document no longer has' : 'documents no longer have'} it.`,
        ),
      );
    },
  };

  // Download as ZIP and Open in tabs act on a selection (#491, stage B).
  const selectionActions: SelectionActions = {
    onDownloadZip: (docs) => {
      persistence
        .downloadStoredZip(docs)
        .then((fileName) => {
          if (fileName !== null) editorStore.noteDownload(fileName);
        })
        .catch((e: unknown) => {
          editorStore.fail(`Could not make the ZIP: ${e instanceof Error ? e.message : String(e)}`);
        });
    },
    onOpenMany: (docs) => {
      if (fromSidebar) closeBrowser();
      persistence
        .openStoredMany(docs.map((d) => d.id))
        .then(refresh)
        .catch((e: unknown) => {
          editorStore.fail(e instanceof Error ? e.message : String(e));
        });
    },
  };

  const actions = {
    openIds,
    renamingId,
    onOpen: open,
    onStartRename: setRenamingId,
    onRename: (id: string, name: string): void => {
      report(persistence.renameStored(id, name));
    },
    onDoneRename: (): void => {
      setRenamingId(null);
    },
    onKeep: (ids: readonly string[]): void => {
      report(persistence.keepStored(ids));
    },
    onRemove: remove,
  };
  // Everything under Recent files is kept, so there is nothing to Keep.
  const { onKeep: _onKeep, ...recentActions } = actions;

  const browser = (browsing || fromSidebar) && (
    <BrowseFilesDialog
      documents={recent ?? []}
      loading={recent === null}
      actions={actions}
      tagActions={tagActions}
      selectionActions={selectionActions}
      onClose={closeBrowser}
    />
  );
  if (dialogOnly) return browser || null;

  const ways = (
    <>
      <div className="empty__ways">
        {!desktop && (
          <>
            {example !== undefined && (
              <button
                type="button"
                className="button button--primary empty__way"
                aria-label={message('Open example: {0}', [example.label])}
                data-tip={example.label}
                onClick={() => {
                  openExample(example);
                }}
              >
                {message('Open example')}
              </button>
            )}
            <button
              type="button"
              className="button empty__way"
              onClick={() => {
                editorStore.requestNewDocument();
              }}
            >
              {message('New sequence')}
            </button>
            <button
              type="button"
              className="button empty__way"
              onClick={() => {
                editorStore.requestNcbi();
              }}
            >
              {message('From NCBI')}
            </button>
          </>
        )}
        <button
          type="button"
          className="button empty__way"
          onClick={() => {
            editorStore.requestMsa();
          }}
        >
          {message('Align several')}
        </button>
      </div>
      <p className="empty__hint empty__paste">
        {message('Or paste a sequence, GenBank or FASTA record here (Ctrl+V).')}
      </p>
    </>
  );

  const privacy = (
    <>
      <details className="empty__privacy">
        <summary>{message('Your data stays in your browser')}</summary>
        <p className="empty__hint">
          {message(
            'Everything stays in your browser: documents are kept here as you work and never uploaded, and no file on your disk is written to. Opening from NCBI sends NCBI the accession numbers you type, and nothing else. Download the ones you want as files. Your browser may ask whether PlasmidPop can keep its data; saying yes protects your documents when disk space runs low.',
          )}
        </p>
      </details>
      <p className="empty__hint empty__licence">
        {message('Free and open source under the')}{' '}
        <a
          className="link"
          href={`${REPOSITORY_URL}/blob/main/LICENSE`}
          target="_blank"
          rel="noreferrer noopener"
        >
          {message('MIT licence')}
        </a>
        {message('; the')}{' '}
        <a className="link" href={REPOSITORY_URL} target="_blank" rel="noreferrer noopener">
          {message('source is on GitHub')}
        </a>
        .
      </p>
    </>
  );

  return (
    <div className="empty">
      <div className="empty__card">
        <p className="empty__lead">
          {desktop
            ? message(
                'Use New / Import in the sidebar to add a sequence, or drop a sequence file here.',
              )
            : touch
              ? message('Open a GenBank, FASTA or SnapGene file.')
              : message('Drop a GenBank, FASTA or SnapGene file anywhere on this page to open it.')}
        </p>
        {ways}
        <div className="empty__start">
          <p className="empty__start-text">
            {message('New here? Learn by doing, or read how it all works.')}
          </p>
          <div className="empty__start-buttons">
            {/* The standalone tutorials (#312): a page of the site, not of the app. */}
            <a
              className="button empty__start-button"
              href={`${import.meta.env.BASE_URL}tutorials/`}
              target="_blank"
              rel="noopener"
              onClick={() => {
                analytics.trackOnce('help', 'tutorials');
              }}
            >
              {message('Tutorials')}
            </a>
            <button
              type="button"
              className="button empty__start-button"
              onClick={() => {
                openGuide('01-getting-started');
              }}
            >
              {message('User guide')}
            </button>
          </div>
        </div>
        {privacy}
      </div>
      {expiring !== null && (
        <p className="recent__notice" role="status">
          {expiring.ids.length === 1
            ? message('1 unkept document')
            : message('{0} unkept documents', [expiring.ids.length.toString()])}{' '}
          {message('will be removed from this browser as early as')}{' '}
          {new Date(expiring.firstAt).toLocaleDateString()}.{' '}
          <button
            type="button"
            className="link"
            onClick={() => {
              report(persistence.keepStored(expiring.ids));
            }}
          >
            {message('Keep') + ' '}
            {expiring.ids.length === 1 ? 'it' : 'them'}
          </button>
        </p>
      )}
      {shown.length > 0 && (
        <section className="recent" aria-label={message('Recent files')}>
          <h2 className="recent__title">{message('Recent files')}</h2>
          <StoredList
            entries={shown.map((row) => ({ type: 'row' as const, row }))}
            actions={recentActions}
          />
        </section>
      )}
      {unkept.length > 0 && (
        <details className="recent recent--unkept" aria-label={message('Unkept documents')}>
          <summary className="recent__title">
            {message('Unkept (')}
            {unkept.length})
          </summary>
          <p className="recent__note">
            {message(
              'Made along the way by cloning, PCR and the like, or fetched for primer design. They are removed',
            ) + ' '}
            {SCRATCH_LIFETIME_DAYS}
            {' ' +
              message(
                'days after you last touched them unless you keep them; editing, renaming or downloading one keeps it too.',
              )}{' '}
            <button
              type="button"
              className="link"
              onClick={() => {
                report(persistence.keepStored(unkept.map((d) => d.id)));
              }}
            >
              {message('Keep all')}
            </button>
          </p>
          <StoredList entries={groupByParent(unkept)} actions={actions} />
        </details>
      )}
      {(recent?.length ?? 0) > 0 && (
        <p className="recent__browse">
          <button
            type="button"
            className="button"
            onClick={() => {
              setBrowsing(true);
            }}
          >
            {message('Browse all files…')}
          </button>
        </p>
      )}
      {browser}
      <StoragePanel documents={recent ?? []} onChanged={refresh} />
    </div>
  );
}
