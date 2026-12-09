import { type ChangeEvent, useRef } from 'react';

import { SEQUENCE_FILE_ACCEPT } from '../openFile';
import { pickerAccept } from '../pickerAccept';
import { editorStore } from '../state/editorStore';
import { persistence } from '../state/persistence';

/** Use the system picker where available, otherwise the same sequence input. */
export function useSequenceFilePicker(
  handle: (files: File[]) => Promise<unknown>,
  multiple = false,
) {
  const ref = useRef<HTMLInputElement>(null);
  const pick = (): void => {
    persistence
      .openWithPicker(handle, multiple)
      .then((handled) => {
        if (!handled) ref.current?.click();
      })
      .catch((e: unknown) => {
        editorStore.fail(e instanceof Error ? e.message : String(e));
      });
  };
  const onChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0) void handle(files);
    e.target.value = '';
  };
  return {
    pick,
    input: {
      ref,
      type: 'file',
      accept: pickerAccept(SEQUENCE_FILE_ACCEPT),
      multiple,
      hidden: true,
      onChange,
    },
  };
}
