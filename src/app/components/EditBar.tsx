import { useRef, useState } from 'react';

import { type Range, type SeqDocument, hasOverhang, hasTool, isEmptyRange, unitName } from '@/core';
import { translate, useLanguage } from '@/i18n/language';
import { localizeLabel, message } from '@/i18n/messages';

import { deleteSelection } from '../editing';
import { BaseStyleMenu } from './BaseStyleMenu';
import { CaseMenu } from './CaseMenu';
import { SequenceEntryDialog } from './SequenceEntryDialog';
import { editorStore } from '../state/editorStore';
import { useEditorState } from '../state/useEditorStore';

function FindIcon() {
  return (
    <svg className="editbar__icon" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="6.5" cy="6.5" r="4.5" />
      <path d="M10 10l4.5 4.5" />
    </svg>
  );
}

function BinIcon() {
  return (
    <svg className="editbar__icon" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.5 6.5v5M9.5 6.5v5" />
    </svg>
  );
}

interface Props {
  readonly doc: SeqDocument;
}

export function EditBar({ doc }: Props) {
  useLanguage();
  const { selection } = useEditorState();
  const hasRange = selection !== null && !isEmptyRange(selection);
  const hasCaret = selection !== null;
  // The less-used controls sit behind More on a narrow bar (container query
  // in styles.css); on a wide one the group is not there to see (#292).
  const [more, setMore] = useState(false);
  const entryButton = useRef<HTMLButtonElement>(null);
  const [entry, setEntry] = useState<{
    documentId: string;
    doc: SeqDocument;
    target: Range;
  } | null>(null);
  const entryLabel =
    doc.alphabet === 'protein'
      ? hasRange
        ? translate('Replace selected residues', '替换选中的残基')
        : translate('Insert residues', '插入残基')
      : hasRange
        ? translate('Replace selected bases', '替换选中的碱基')
        : translate('Insert bases', '插入碱基');
  const closeEntry = (): void => {
    setEntry(null);
    entryButton.current?.focus();
  };

  return (
    <div className="editbar" role="toolbar" aria-label={message('Edit')}>
      <button
        type="button"
        className="button button--small"
        disabled={!hasRange}
        data-tip={message('Annotate the selected {0} as a new feature', [
          localizeLabel(unitName(doc.alphabet, true)),
        ])}
        onClick={() => {
          editorStore.addFeatureFromSelection();
        }}
      >
        {message('Add feature')}
      </button>
      <button
        type="button"
        className="button button--small"
        disabled={!hasRange}
        aria-label={message('Delete selection')}
        data-tip={message('Delete selection')}
        onClick={() => {
          if (selection !== null) editorStore.applyPlan(deleteSelection(doc, selection));
        }}
      >
        <BinIcon />
      </button>
      <span className="editbar__divider" />
      {hasTool(doc, 'reverseComplement') && (
        <button
          type="button"
          className="button button--small"
          data-tip={message('Reverse-complement the whole sequence; features follow')}
          onClick={() => {
            editorStore.apply({ type: 'reverseComplement' });
          }}
        >
          {message('Reverse complement')}
        </button>
      )}
      {/* Only a sticky-ended linear molecule has anything to blunt (#8). */}
      {hasOverhang(doc.ends) && (
        <>
          <button
            type="button"
            className="button button--small"
            data-tip={message(
              'Klenow or T4 DNA polymerase: fill 5′ overhangs in, chew 3′ ones back',
            )}
            onClick={() => {
              editorStore.apply({ type: 'bluntEnds', method: 'fill' });
            }}
          >
            {message('Blunt (fill in)')}
          </button>
          <button
            type="button"
            className="button button--small"
            data-tip={message('Mung bean nuclease: remove every overhang, 5′ or 3′')}
            onClick={() => {
              editorStore.apply({ type: 'bluntEnds', method: 'trim' });
            }}
          >
            {message('Blunt (trim)')}
          </button>
        </>
      )}
      <div className={`editbar__more${more ? ' editbar__more--open' : ''}`}>
        <button
          type="button"
          className="button button--small editbar__more-toggle"
          aria-haspopup="true"
          aria-expanded={more}
          onClick={() => {
            setMore(!more);
          }}
        >
          {message('More') + ' '}
          <span className="button__caret">▾</span>
        </button>
        <div className="editbar__more-items">
          <BaseStyleMenu doc={doc} selection={selection} />
          <CaseMenu selection={selection} />
          {/* A protein is linear, and has one strand (#66). */}
          {hasTool(doc, 'circular') && (
            <>
              {doc.isCircular && (
                <button
                  type="button"
                  className="button button--small"
                  disabled={!hasCaret}
                  data-tip={message(
                    'Make the base after the cursor (or the selection start) base 1',
                  )}
                  onClick={() => {
                    if (selection !== null)
                      editorStore.apply({ type: 'setOrigin', position: selection.start });
                  }}
                >
                  {message('Set origin here')}
                </button>
              )}
              <button
                type="button"
                className="button button--small"
                data-tip={
                  doc.isCircular
                    ? message('Treat the sequence as linear')
                    : message('Treat the sequence as circular')
                }
                onClick={() => {
                  editorStore.apply({
                    type: 'setTopology',
                    topology: doc.isCircular ? 'linear' : 'circular',
                  });
                }}
              >
                {doc.isCircular ? message('Make linear') : message('Make circular')}
              </button>
            </>
          )}
        </div>
      </div>
      <button
        type="button"
        className="button button--small"
        aria-label={message('Find…')}
        data-tip={message('Find {0} or features (Ctrl+F)', [
          localizeLabel(unitName(doc.alphabet, true)),
        ])}
        onClick={() => {
          editorStore.setFindOpen(true);
        }}
      >
        <FindIcon />
      </button>
      <button
        ref={entryButton}
        type="button"
        className="button button--small"
        aria-haspopup="dialog"
        data-tip={message(
          'Type {0} to insert, Backspace to delete. Ctrl+C copies the selection with its features, Ctrl+V pastes.',
          [localizeLabel(unitName(doc.alphabet, true))],
        )}
        onClick={() => {
          const active = editorStore.documentState();
          if (active?.history.present !== doc) return;
          setEntry({
            documentId: active.documentId,
            doc,
            target: selection ?? { start: doc.length, end: doc.length },
          });
        }}
      >
        {entryLabel}…
      </button>
      {entry !== null && <SequenceEntryDialog {...entry} onClose={closeEntry} />}
    </div>
  );
}
