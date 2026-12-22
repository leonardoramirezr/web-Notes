import { en, type Strings } from './en.ts';
import { es } from './es.ts';

/** The first language of the browser that the app speaks. */
export const language: 'en' | 'es' =
  navigator.languages.map((tag) => tag.slice(0, 2)).find((code) => code === 'es' || code === 'en') === 'es'
    ? 'es'
    : 'en';

export const t: Strings = language === 'es' ? es : en;

const relativeTime = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, seconds: number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

/** "yesterday", "3 weeks ago"… Both dates are seconds since 1970. */
export function formatRelative(date: number, now: number): string {
  const elapsed = Math.max(0, now - date);
  const [unit, seconds] = UNITS.find(([, size]) => elapsed >= size) ?? ['second', 60];
  return relativeTime.format(-Math.floor(elapsed / seconds), unit);
}
