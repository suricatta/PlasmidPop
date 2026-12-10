import { useState } from 'react';

import { type SeqDocument, describeEnds, formatLength, hasTool } from '@/core';
import { isTauriDesktop } from '@/desktop/bridge';
import { localizeLabel, message } from '@/i18n/messages';

import { analytics } from '../analytics';
import { compareWithFile } from '../compare';
import { EXAMPLES } from '../examples';
import { openExample, openFiles } from '../openFile';
import { HelpButton } from '../help/HelpButton';
import { CompareChooser } from './CompareChooser';
import { EditsMenu } from './EditsMenu';
import { FileMenu } from './FileMenu';
import { FormatMenu } from './FormatMenu';
import { useAltKey, useBindingLabel } from './useAltKey';
import { HistoryMenu } from './HistoryMenu';
import { ToolbarContent } from './ToolbarIcon';
import { InlineRename } from './InlineRename';
import { Logo } from './Logo';
import { renameNote, topologyNote } from '../editsView';
import { useIdentityChange } from '../state/editDiff';
import { editorStore, effectiveEditsBaseline } from '../state/editorStore';
import { PHONE_QUERY, SHOW_IN_FORMAT_QUERY, VIEW_MENU_QUERY } from '../state/layout';
import { useEditorState } from '../state/useEditorStore';
import { useMediaQuery } from './useMediaQuery';
import { useSequenceFilePicker } from './useSequenceFilePicker';
import { ViewMenu } from './ViewMenu';
import { Settings } from './Settings';
import { VIEWS } from './viewChoices';

interface Props {
  readonly doc: SeqDocument | null;
}

function segmentedClass(active: boolean): string {
  return `segmented__button${active ? ' segmented__button--active' : ''}`;
}

export function Toolbar({ doc }: Props) {
  const desktop = isTauriDesktop();
  const state = useEditorState();
  const { showComplement, showTranslations, showCutSites, view, dirty, front, documents } = state;
  // A rename or a change of topology marks no base, so the toolbar, where the
  // name and the shape are written, is where the edit marks say so (#31).
  const identity = useIdentityChange();
  const comparedName =
    effectiveEditsBaseline(state) === 'compared' ? (state.compared?.name ?? null) : null;
  const nameWas = identity?.nameWas ?? null;
  const topologyWas = identity?.topologyWas ?? null;
  const renamedNote = nameWas === null ? null : renameNote(nameWas, comparedName);
  const shapeNote = topologyWas === null ? null : topologyNote(topologyWas, comparedName);
  const openPicker = useSequenceFilePicker(openFiles, true);
  const comparePicker = useSequenceFilePicker(async ([file]) => {
    if (file !== undefined) await compareWithFile(file);
  });
  const onOpenFile = desktop ? undefined : openPicker.pick;
  // With another tab open there is a choice to make first (#37); with none,
  // the only thing to compare with is a file, and the picker is the question.
  const compare = (): void => {
    if (documents.length > 1) editorStore.requestComparison();
    else comparePicker.pick();
  };
  // Alt+K: Compare with…, while there is a document to compare (#34).
  const viewKey = useBindingLabel('cycle-view');
  useAltKey(
    'compare-with',
    doc === null
      ? null
      : () => {
          analytics.shortcut('alt+k');
          compare();
        },
  );
  const [renaming, setRenaming] = useState(false);
  // A phone's toolbar is the name and the File menu. The view switcher is
  // the shell's own bar there, and the toggles, Format, Edits and History
  // are for editing, which a phone does not do.
  const phone = useMediaQuery(PHONE_QUERY);
  // Where the three toggles would take a row of their own (a stacked
  // window, a phone on its side) they are items in Format instead (#296).
  const showInFormat = useMediaQuery(SHOW_IN_FORMAT_QUERY);
  // Below 900 px the three-way view switch is one menu button (#495); the
  // toolbar renders one or the other, never both with one hidden by CSS.
  const viewAsMenu = useMediaQuery(VIEW_MENU_QUERY);

  const example = EXAMPLES[0];

  return (
    <header className="toolbar">
      <h1 className="toolbar__brand">
        {/* Logo as home: back to the file list, like a site's logo goes to its
            front page — from a document and from the Bench alike. On the file
            list it is still a live button, as a site's logo is on its own
            front page; there it simply stays put. */}
        <button
          type="button"
          className="toolbar__home"
          data-tip={
            front === 'files'
              ? desktop
                ? message('{0}: the file list', [__DESKTOP_PRODUCT_NAME__])
                : message('PlasmidPop: the file list')
              : message('Show files (the open tabs stay open)')
          }
          onClick={() => {
            editorStore.showFiles();
          }}
        >
          {desktop ? (
            <span className="toolbar__desktop-name">{__DESKTOP_PRODUCT_NAME__}</span>
          ) : (
            <Logo />
          )}
        </button>
      </h1>
      {doc !== null && (
        <div className="toolbar__doc">
          {renaming ? (
            <InlineRename
              value={doc.name}
              label={message('Document name')}
              className="toolbar__rename"
              onCommit={(name) => {
                editorStore.apply({ type: 'rename', name });
              }}
              onDone={() => {
                setRenaming(false);
              }}
            />
          ) : (
            <button
              type="button"
              className={`toolbar__name${renamedNote === null ? '' : ' toolbar__name--changed'}`}
              data-tip={message('{0}{1}Click to rename “{2}”', [
                renamedNote === null ? '' : `${renamedNote}\n`,
                doc.metadata.description === '' ? '' : `${doc.metadata.description}\n`,
                doc.name,
              ])}
              onClick={() => {
                setRenaming(true);
              }}
            >
              {doc.name}
              {dirty && (
                <span
                  className="toolbar__dirty"
                  data-tip={message('Changed since the last download')}
                >
                  {' '}
                  •
                </span>
              )}
            </button>
          )}
          <span className="toolbar__meta">
            {formatLength(doc.length, doc.alphabet)},{' '}
            {shapeNote === null ? (
              doc.isProtein ? (
                message('protein')
              ) : (
                message(doc.topology)
              )
            ) : (
              <span className="toolbar__changed" data-tip={shapeNote}>
                {message(doc.topology)}
              </span>
            )}
            {/* Only a molecule something has cut has ends worth naming. */}
            {doc.ends !== null && (
              <span data-tip={message('Ends: {0}', [describeEnds(doc.ends)])}>
                {' '}
                · {describeEnds(doc.ends)}
              </span>
            )}
          </span>
        </div>
      )}
      {/* The actions and the ? are one flex item, so a row that cannot hold them
          breaks before both and the ? is never left alone on a row (#494). */}
      <div className="toolbar__end">
        <div className="toolbar__actions">
          {doc === null ? (
            <div className="toolbar__group">
              {/* On the Bench, Undo and Redo are the shelf's (item 49). */}
              {front === 'bench' && !phone && <HistoryMenu />}
              {onOpenFile !== undefined && (
                <>
                  <button
                    type="button"
                    className="button"
                    data-tip={message('Start an empty sequence to type or paste into')}
                    onClick={() => {
                      editorStore.requestNewDocument();
                    }}
                  >
                    {message('New')}
                  </button>
                  {example !== undefined && (
                    <button
                      type="button"
                      className="button toolbar__example"
                      onClick={() => {
                        openExample(example);
                      }}
                    >
                      {message('Open example')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="button"
                    data-tip={message(
                      'Fetch GenBank or GenPept records by accession number. Only the accessions are sent, to NCBI.',
                    )}
                    onClick={() => {
                      editorStore.requestNcbi();
                    }}
                  >
                    {message('From NCBI…')}
                  </button>
                  <button type="button" className="button button--primary" onClick={onOpenFile}>
                    {message('Open file')}
                  </button>
                </>
              )}
            </div>
          ) : phone ? (
            <FileMenu doc={doc} onOpenFile={onOpenFile} onCompare={compare} />
          ) : (
            <>
              <FileMenu doc={doc} onOpenFile={onOpenFile} onCompare={compare} />
              <HistoryMenu />
              {/* A protein has no map to show beside its residues (#66). */}
              {hasTool(doc, 'circular') && viewAsMenu && <ViewMenu />}
              {hasTool(doc, 'circular') && !viewAsMenu && (
                <div
                  className="segmented"
                  role="group"
                  aria-label={message('View')}
                  data-tip={message('{0} steps through the three', [viewKey])}
                >
                  {VIEWS.map(({ mode, label }) => (
                    <button
                      key={mode}
                      type="button"
                      className={segmentedClass(view === mode)}
                      aria-pressed={view === mode}
                      onClick={() => {
                        analytics.trackOnce('view', 'mode', mode);
                        editorStore.setView(mode);
                      }}
                    >
                      {localizeLabel(label)}
                    </button>
                  ))}
                </div>
              )}
              {/* A protein has one strand, no CDS under it and no sites to cut (#66). */}
              {hasTool(doc, 'complement') && !showInFormat && (
                <div className="segmented toolbar__show" role="group" aria-label={message('Show')}>
                  <button
                    type="button"
                    className={segmentedClass(showComplement)}
                    aria-pressed={showComplement}
                    aria-label={message('Complement')}
                    data-tip={message('Show the complement strand (Alt+C)')}
                    onClick={() => {
                      analytics.trackOnce('view', 'toggle', 'complement');
                      editorStore.setShowComplement(!showComplement);
                    }}
                  >
                    <ToolbarContent icon="complement">{message('Complement')}</ToolbarContent>
                  </button>
                  <button
                    type="button"
                    className={segmentedClass(showTranslations)}
                    aria-pressed={showTranslations}
                    aria-label={message('Translations')}
                    data-tip={message('Show amino acids under CDS features (Alt+T)')}
                    onClick={() => {
                      analytics.trackOnce('view', 'toggle', 'translations');
                      editorStore.setShowTranslations(!showTranslations);
                    }}
                  >
                    <ToolbarContent icon="translations">{message('Translations')}</ToolbarContent>
                  </button>
                  <button
                    type="button"
                    className={segmentedClass(showCutSites)}
                    aria-pressed={showCutSites}
                    aria-label={message('Cut sites')}
                    data-tip={message(
                      'Show cut sites of the enzymes ticked in the Enzymes tab; hiding them keeps the ticks (Alt+R)',
                    )}
                    onClick={() => {
                      analytics.trackOnce('view', 'toggle', 'cut-sites');
                      editorStore.setShowCutSites(!showCutSites);
                    }}
                  >
                    <ToolbarContent icon="cutSites">{message('Cut sites')}</ToolbarContent>
                  </button>
                </div>
              )}
              <FormatMenu viewToggles={showInFormat && hasTool(doc, 'complement')} />
              <EditsMenu />
            </>
          )}
          {!desktop && <input {...openPicker.input} />}
          <input {...comparePicker.input} aria-label={message('File to compare with')} />
          {doc !== null && <CompareChooser onPickFile={comparePicker.pick} />}
        </div>
        <Settings />
        <HelpButton />
      </div>
    </header>
  );
}
