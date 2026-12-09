import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { type Feature, type Range, type SeqDocument } from '@/core';
import { translate, useLanguage } from '@/i18n/language';

import { copySelectionFragment } from '../clipboard';
import { editorStore } from '../state/editorStore';
import { hideFollowTooltip } from './tooltip';

export interface CanvasMenuTarget {
  readonly doc: SeqDocument;
  readonly feature?: Feature;
  readonly selection?: Range;
  readonly x: number;
  readonly y: number;
}

interface Props {
  readonly target: CanvasMenuTarget;
  readonly onClose: () => void;
}

export function CanvasContextMenu({ target, onClose }: Props) {
  useLanguage();
  const ref = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const menu = ref.current;
    if (menu === null) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !menu.contains(active)) previousFocus.current = active;
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(target.x, window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(target.y, window.innerHeight - height - 8))}px`;
    menu.querySelector('button')?.focus({ preventScroll: true });
  }, [target]);

  useEffect(() => {
    hideFollowTooltip();
    const away = (event: PointerEvent): void => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', away);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const { doc, feature, selection } = target;
  const editLabel =
    feature?.type === 'primer_bind'
      ? translate('Edit Primer', '编辑引物')
      : translate('Edit Feature', '编辑注释');
  const closeAndRestoreFocus = (): void => {
    onClose();
    previousFocus.current?.focus({ preventScroll: true });
  };
  const copy = (reverse: boolean): void => {
    const current = editorStore.getState().selection;
    if (
      editorStore.document === doc &&
      selection !== undefined &&
      current?.start === selection.start &&
      current.end === selection.end
    ) {
      copySelectionFragment(doc, selection, reverse);
    }
    closeAndRestoreFocus();
  };
  return createPortal(
    <div
      ref={ref}
      className="menu__list"
      role="menu"
      aria-label={selection === undefined ? editLabel : translate('Sequence selection', '序列选区')}
      style={{ position: 'fixed', right: 'auto', width: 'max-content' }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          closeAndRestoreFocus();
          return;
        }
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const items = Array.from(e.currentTarget.querySelectorAll('button'));
        const index = items.findIndex((item) => item === document.activeElement);
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : (index + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
        items[next]?.focus({ preventScroll: true });
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onClose();
      }}
    >
      {feature !== undefined && (
        <button
          type="button"
          className="menu__item"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            onClose();
            // A document switch or edit must not send this action to a stale ID.
            if (editorStore.document !== doc) return;
            editorStore.setSidebarTab('features');
            editorStore.setSidebarOpen(true);
            editorStore.selectFeature(feature.id);
            editorStore.editFeature(feature.id);
          }}
        >
          {editLabel}
        </button>
      )}
      {selection !== undefined && (
        <>
          <button
            type="button"
            className="menu__item"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              copy(false);
            }}
          >
            {translate('Copy forward', '复制正向序列')}
          </button>
          {!doc.isProtein && (
            <button
              type="button"
              className="menu__item"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                copy(true);
              }}
            >
              {translate('Copy reverse complement', '复制反向互补序列')}
            </button>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
