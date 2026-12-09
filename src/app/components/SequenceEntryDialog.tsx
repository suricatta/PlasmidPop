import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  InvalidSequenceError,
  type Alphabet,
  type Range,
  type SeqDocument,
  isEmptyRange,
} from '@/core';
import { translate } from '@/i18n/language';

import { typeText } from '../editing';
import { editorStore } from '../state/editorStore';

interface Props {
  readonly documentId: string;
  readonly doc: SeqDocument;
  readonly target: Range;
  readonly onClose: () => void;
}

function sequenceEntryTitle(alphabet: Alphabet, replace: boolean): string {
  if (alphabet === 'protein') {
    return replace
      ? translate('Replace selected residues', '替换选中的残基')
      : translate('Insert residues', '插入残基');
  }
  return replace
    ? translate('Replace selected bases', '替换选中的碱基')
    : translate('Insert bases', '插入碱基');
}

export function SequenceEntryDialog({ documentId, doc, target, onClose }: Props) {
  const titleId = useId();
  const detailsId = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const replace = !isEmptyRange(target);
  const count = target.end - target.start;
  const insertion =
    target.start === 0
      ? translate('Insert before position 1.', '在第 1 位前插入。')
      : translate(`Insert after position ${target.start}.`, `在第 ${target.start} 位后插入。`);
  const replacement =
    doc.alphabet === 'protein'
      ? translate(
          `Replace ${count} selected ${count === 1 ? 'residue' : 'residues'}.`,
          `替换选中的 ${count} 个残基。`,
        )
      : translate(
          `Replace ${count} selected ${count === 1 ? 'base' : 'bases'}.`,
          `替换选中的 ${count} 个碱基。`,
        );

  useEffect(() => {
    input.current?.focus();
  }, []);

  return createPortal(
    <div className="dialog-backdrop">
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={detailsId}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          // The stored range only applies to the original tab and document snapshot.
          const active = editorStore.documentState();
          if (active?.documentId !== documentId || active.history.present !== doc) {
            setError(
              translate(
                'The active document changed. Close and reopen this dialog to edit it.',
                '当前文档已更改。请关闭并重新打开此对话框后再编辑。',
              ),
            );
            return;
          }
          let plan: ReturnType<typeof typeText>;
          try {
            plan = typeText(doc, target, text);
          } catch (cause) {
            if (!(cause instanceof InvalidSequenceError)) throw cause;
            setError(translate('Enter only valid sequence letters.', '请输入有效的序列字母。'));
            return;
          }
          if (plan === null) return;
          // An explicit toolbar edit must not merge with a run of keyboard typing.
          editorStore.applyPlan({ op: plan.op, selectionAfter: plan.selectionAfter });
          onClose();
        }}
      >
        <h2 className="dialog__title" id={titleId}>
          {sequenceEntryTitle(doc.alphabet, replace)}
        </h2>
        <div className="dialog__body">
          <p id={detailsId}>{replace ? replacement : insertion}</p>
          <label className="ncbi-open__field">
            <span>{translate('Sequence', '序列')}</span>
            <textarea
              ref={input}
              className="panel__textarea"
              rows={5}
              spellCheck={false}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </label>
          {error !== null && (
            <p className="panel__note panel__note--warn" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="dialog__actions">
          <button type="button" className="button" onClick={onClose}>
            {translate('Cancel', '取消')}
          </button>
          <button type="submit" className="button button--primary">
            {replace ? translate('Replace', '替换') : translate('Insert', '插入')}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
