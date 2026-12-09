import { useMemo, useState } from 'react';

import {
  PRIMER_LENGTH_LIMITS,
  type Range,
  type SeqDocument,
  formatGc,
  formatLength,
  fractionAtLeast,
  gcContentOfRange,
  hasTool,
  isValidRange,
  meltingTemperature,
  oneBasedEnd,
  unitName,
} from '@/core';
import { localizeLabel, message } from '@/i18n/messages';

import { copyText } from '../clipboard';
import {
  REPORT_ADDRESS,
  canMailReport,
  currentEnvironment,
  mailtoUrl,
  warningFacts,
  warningReport,
} from '../reportProblem';
import { useDocumentChecksum } from '../state/documentChecksum';
import { editorStore } from '../state/editorStore';
import { useEditorState } from '../state/useEditorStore';

interface Props {
  readonly doc: SeqDocument | null;
}

/**
 * The selection's GC content for the status bar, or '' for a protein, a
 * caret, or a selection of bases that say nothing (all N). The range may run
 * on past the end of a circular sequence.
 */
function selectionGc(
  text: string,
  doc: SeqDocument,
  selection: { start: number; end: number },
): string {
  if (selection.end <= selection.start || !hasTool(doc, 'gc')) return '';
  const gc = gcContentOfRange(text, selection.start, selection.end, doc.isCircular);
  return gc === null ? '' : `, GC ${formatGc(gc)}`;
}

/** Undefined hides the field; null marks a DNA interval this oligo model cannot estimate. */
function selectionTm(doc: SeqDocument, selection: Range): number | null | undefined {
  const length = selection.end - selection.start;
  if (doc.isProtein || length <= 0 || !isValidRange(selection, doc.length, doc.topology))
    return undefined;
  // Limit the estimate and any sequence extraction to oligo-sized selections.
  if (length < 2 || length > PRIMER_LENGTH_LIMITS.max) return null;
  const bases = doc.subsequence(selection);
  return /^[ACGT]+$/i.test(bases) ? meltingTemperature(bases) : null;
}

function describeSelection(doc: SeqDocument, selection: { start: number; end: number }): string {
  if (selection.start === selection.end) {
    return message('Cursor after {0} {1}', [
      localizeLabel(unitName(doc.alphabet)),
      selection.start.toLocaleString(),
    ]);
  }
  const length = selection.end - selection.start;
  const from = selection.start + 1;
  const to = oneBasedEnd(selection.end, doc.length);
  return message('{0} selected, {1} to {2}', [
    formatLength(length, doc.alphabet),
    from.toLocaleString(),
    to.toLocaleString(),
  ]);
}

/**
 * The report offer under the opening warnings (#459): content may have been
 * left out. The report lists the warnings' counts, categories and line
 * numbers, never their text (which can quote the file).
 */
function WarningReport({
  warnings,
  fileName,
}: {
  readonly warnings: readonly { readonly message: string; readonly line?: number }[];
  readonly fileName: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const report = warningReport(warningFacts(warnings, fileName), currentEnvironment());
  return (
    <p className="statusbar__report">
      {message('Content may have been left out.')}{' '}
      {canMailReport() && (
        <a href={mailtoUrl(REPORT_ADDRESS, report)}>{message('Report this problem')}</a>
      )}{' '}
      <button
        type="button"
        className="button button--quiet"
        data-tip={message(
          'Copies a short report with no file name or file content, to paste into an email',
        )}
        onClick={() => {
          copyText(report.body);
          setCopied(true);
        }}
      >
        {copied ? message('Copied') : message('Copy report')}
      </button>
    </p>
  );
}

export function StatusBar({ doc }: Props) {
  const { selection, warnings, error, errorCountdown, fileName, front, readConfidentQuality } =
    useEditorState();
  const [showWarnings, setShowWarnings] = useState(false);
  const [copied, setCopied] = useState(false);
  // A plasmid's is a SHA-1 in the render; a large document's comes from the
  // worker a moment later, and is undefined until then (#270).
  const checksum = useDocumentChecksum(doc);
  const read = doc?.read ?? null;
  // The text is fetched only while something is selected, and the count is a
  // single pass over the selection.
  const gcText = useMemo(
    () =>
      doc !== null && selection !== null && selection.end > selection.start
        ? selectionGc(doc.sequence.toString(), doc, selection)
        : '',
    [doc, selection],
  );
  const tm = useMemo(
    () => (doc !== null && selection !== null ? selectionTm(doc, selection) : undefined),
    [doc, selection],
  );

  return (
    <footer className="statusbar">
      {showWarnings && warnings.length > 0 && (
        <ul className="statusbar__warnings">
          {warnings.map((w, i) => (
            <li key={i}>
              {w.line === undefined ? '' : message('Line {0}: ', [w.line])}
              {w.message}
            </li>
          ))}
        </ul>
      )}
      {showWarnings && warnings.length > 0 && (
        <WarningReport warnings={warnings} fileName={fileName} />
      )}
      <div className="statusbar__row">
        <span className="statusbar__selection">
          {front === 'bench'
            ? message('Cloning Bench')
            : doc === null
              ? message('No sequence open')
              : selection === null
                ? message('Nothing selected')
                : `${describeSelection(doc, selection)}${gcText}`}
          {front !== 'bench' && tm !== undefined && (
            <>
              {', '}
              <span
                data-tip={
                  tm === null
                    ? message('Tm requires 2–{0} unambiguous DNA bases (A, C, G, T).', [
                        PRIMER_LENGTH_LIMITS.max,
                      ])
                    : message(
                        'Nearest-neighbour estimate at 50 mM monovalent salt and 500 nM oligo.',
                      )
                }
              >
                {tm === null
                  ? message('Tm unavailable')
                  : message('Estimated Tm: {0} °C', [tm.toFixed(1)])}
              </span>
            </>
          )}
        </span>
        {error === null ? (
          <span />
        ) : (
          // Keyed by nonce so a repeated rejection restarts the fade and the ring.
          <div
            key={errorCountdown?.nonce}
            className={
              errorCountdown === null
                ? 'statusbar__error'
                : 'statusbar__error statusbar__error--fading'
            }
            style={
              errorCountdown === null
                ? undefined
                : {
                    animationDelay: `${errorCountdown.durationMs}ms`,
                    animationDuration: `${errorCountdown.fadeMs}ms`,
                  }
            }
            role="alert"
          >
            <span data-tip={error}>{error}</span>
            <button
              type="button"
              className="statusbar__dismiss"
              aria-label={message('Dismiss')}
              data-tip={message('Dismiss')}
              onClick={() => {
                editorStore.dismissError();
              }}
            >
              {errorCountdown === null ? (
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                </svg>
              ) : (
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <circle className="statusbar__countdown-track" cx="8" cy="8" r="6" />
                  <circle
                    className="statusbar__countdown-arc"
                    cx="8"
                    cy="8"
                    r="6"
                    style={{ animationDuration: `${errorCountdown.durationMs}ms` }}
                  />
                </svg>
              )}
            </button>
          </div>
        )}
        <span className="statusbar__right">
          {warnings.length > 0 && (
            <button
              type="button"
              className="button button--quiet"
              aria-expanded={showWarnings}
              onClick={() => {
                setShowWarnings((v) => !v);
              }}
            >
              {warnings.length === 1
                ? message('1 warning')
                : message('{0} warnings', [warnings.length])}
              {' ' + message('while opening')}
            </button>
          )}
          {read !== null && (
            <span
              className="statusbar__read"
              data-tip={`This document is a sequencing read: its base qualities${read.trace === null ? '' : ' and trace'} are kept with it. Q20 is one error in a hundred bases or fewer, Q30 one in a thousand; the threshold is set in the Align tab.`}
            >
              {message('Read, {0}% Q{1}+', [
                String(Math.round(fractionAtLeast(read, readConfidentQuality) * 100)),
                String(readConfidentQuality),
              ])}
            </span>
          )}
          {checksum === undefined && doc !== null && (
            <span
              className="statusbar__checksum statusbar__checksum--pending"
              aria-busy="true"
              data-tip={message("The molecule's SEGUID v2 name is being worked out.")}
            >
              {`${doc.isProtein ? 'lsseguid' : doc.topology === 'circular' ? 'cdseguid' : 'ldseguid'}=…`}
            </span>
          )}
          {checksum != null && (
            <button
              type="button"
              className="button button--quiet statusbar__checksum"
              data-tip={
                doc?.isProtein === true
                  ? `${checksum.text}\nThe protein's SEGUID v2 name: the same for these residues in either case. Click to copy it in full.`
                  : `${checksum.text}\nThe molecule's SEGUID v2 name: the same for this sequence whatever origin it is written from and whichever strand is on top. Click to copy it in full.`
              }
              onClick={() => {
                copyText(checksum.text);
                setCopied(true);
                window.setTimeout(() => {
                  setCopied(false);
                }, 2000);
              }}
            >
              {copied ? message('Checksum copied') : `${checksum.kind}=${checksum.short}…`}
            </button>
          )}
          {fileName !== null && <span className="statusbar__file">{fileName}</span>}
        </span>
      </div>
    </footer>
  );
}
