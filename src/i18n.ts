import { english } from "./locales/en";

/** Compatibility with the v0.5 translation call sites; language follows English/system-English. */
export function getLanguage(): "en" {
  return "en";
}

export function t(key: string, ...args: Array<string | number>): string {
  let value = (english as Record<string, string>)[key] ?? key;
  args.forEach((arg, index) => {
    value = value.replaceAll(`{${index}}`, String(arg));
  });
  return value;
}

export const tHtml = t;
