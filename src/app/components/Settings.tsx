import { useEffect, useRef, useState } from 'react';

import { isLanguage, setLanguage, useLanguage } from '@/i18n/language';
import { isTauriDesktop } from '@/desktop/bridge';
import { message } from '@/i18n/messages';

export function Settings() {
  const language = useLanguage();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (open) select.current?.focus();
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
        }}
      >
        {message('Settings')}
      </button>
      {open && (
        <div className="dialog-backdrop">
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="app-settings-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                close();
              }
              if (event.key === 'Tab') {
                const controls =
                  event.currentTarget.querySelectorAll<HTMLElement>('select, button');
                if (event.shiftKey && document.activeElement === controls[0]) {
                  event.preventDefault();
                  controls[1]?.focus();
                } else if (!event.shiftKey && document.activeElement === controls[1]) {
                  event.preventDefault();
                  controls[0]?.focus();
                }
              }
            }}
          >
            <h2 className="dialog__title" id="app-settings-title">
              {message('Settings')}
            </h2>
            <div className="dialog__body">
              <label className="panel__field">
                {message('Language')}
                <select
                  ref={select}
                  className="panel__search"
                  value={language}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (isLanguage(value)) setLanguage(value);
                  }}
                >
                  <option value="en" lang="en">
                    English
                  </option>
                  <option value="zh-CN" lang="zh-CN">
                    简体中文
                  </option>
                </select>
              </label>
              {isTauriDesktop() && (
                <section aria-labelledby="app-about-title">
                  <h3 id="app-about-title">{message('About')}</h3>
                  <p className="panel__note">
                    {__DESKTOP_PRODUCT_NAME__} {__DESKTOP_VERSION__}
                  </p>
                  <p className="panel__note">
                    {message(
                      'An unofficial desktop fork of PlasmidPop by Matej Usaj and PlasmidPop contributors. Licensed under MIT.',
                    )}
                  </p>
                </section>
              )}
            </div>
            <div className="dialog__actions">
              <button type="button" className="button button--primary" onClick={close}>
                {message('Done')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
