import { translate } from './language';
import zhCN from './zh-CN.json';

export type MessageKey = keyof typeof zhCN;

/** English source messages double as keys; only call this for application-owned copy.
 * Indexed placeholders can be reordered in a translation. Values are never translated.
 */
export function message(key: MessageKey, values: readonly (string | number)[] = []): string {
  return translate(key, zhCN[key]).replace(/\{(\d+)\}/g, (match, index: string) => {
    return String(values[Number(index)] ?? match);
  });
}

/** For application-owned option labels stored in configuration tables. */
export function localizeLabel(label: string): string {
  return Object.hasOwn(zhCN, label) ? translate(label, zhCN[label as MessageKey]) : label;
}
