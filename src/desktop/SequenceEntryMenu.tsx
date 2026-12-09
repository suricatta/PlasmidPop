import { type KeyboardEvent, useId, useLayoutEffect, useRef } from 'react';

import { useMenu } from '@/app/components/useMenu';
import { useSequenceFilePicker } from '@/app/components/useSequenceFilePicker';
import { EXAMPLES } from '@/app/examples';
import { openExample, openFiles } from '@/app/openFile';
import { editorStore } from '@/app/state/editorStore';
import { type MessageKey, message } from '@/i18n/messages';

export function SequenceEntryMenu({ collapsed }: { readonly collapsed: boolean }) {
  const { open, setOpen, close, ref } = useMenu();
  const trigger = useRef<HTMLButtonElement>(null);
  const enterAtEnd = useRef(false);
  const menuId = useId();
  const label = message('New / Import');
  const picker = useSequenceFilePicker(openFiles, true);
  const example = EXAMPLES[0];
  const items: [MessageKey, () => void][] = [
    [
      'New sequence',
      () => {
        editorStore.requestNewDocument();
      },
    ],
    ['Open local file…', picker.pick],
    [
      'Get from NCBI…',
      () => {
        editorStore.requestNcbi();
      },
    ],
  ];
  if (example !== undefined) items.push(['Open example', () => openExample(example)]);

  useLayoutEffect(() => {
    if (!open) return;
    const buttons = ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    if (buttons !== undefined) buttons[enterAtEnd.current ? buttons.length - 1 : 0]?.focus();
  }, [open, ref]);

  const dismiss = (): void => {
    close();
    trigger.current?.focus();
  };
  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
      return;
    }
    // Restore the trigger as Tab's starting point; let the browser move focus.
    if (e.key === 'Tab') {
      dismiss();
      return;
    }
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : step !== 0
            ? (index + step + buttons.length) % buttons.length
            : -1;
    if (next < 0) return;
    e.preventDefault();
    buttons[next]?.focus();
  };

  return (
    <div
      className="menu desktop-ws__entry"
      ref={ref}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="button desktop-ws__entry-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-tip={collapsed ? label : undefined}
        onClick={() => {
          enterAtEnd.current = false;
          setOpen(!open);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          enterAtEnd.current = e.key === 'ArrowUp';
          setOpen(true);
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path d="M8 3v10M3 8h10" />
        </svg>
        {!collapsed && (
          <>
            <span className="desktop-ws__entry-label">{label}</span>
            <span aria-hidden="true">▾</span>
          </>
        )}
      </button>
      {open && (
        <div
          id={menuId}
          className="menu__list menu__list--start"
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
        >
          {items.map(([name, action]) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className="menu__item"
              tabIndex={-1}
              onClick={() => {
                dismiss();
                action();
              }}
            >
              {message(name)}
            </button>
          ))}
        </div>
      )}
      <input {...picker.input} aria-label={message('Open local file…')} />
    </div>
  );
}
