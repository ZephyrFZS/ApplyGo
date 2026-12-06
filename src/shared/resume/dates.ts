import { partialDateSchema } from '../schemas';
import type { PartialDate } from '../types';

const MONTH_NAME: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/** Open-ended ends: Chinese 至今/现在, English Present/Current/Expected (not system “today”). */
export function isResumePresent(value: string | undefined): boolean {
  return /^(?:至今|现在|present|current|expected)$/i.test(value?.trim() ?? '');
}

function fromParts(year: number, month?: number, day?: number): PartialDate | null {
  const value = {
    year,
    ...(month ? { month } : {}),
    ...(day ? { day } : {}),
  };
  const parsed = partialDateSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Parse a single resume date token; never invents a month for bare Expected. */
export function parseResumeDateToken(text: string | undefined): PartialDate | null {
  if (!text) return null;
  const raw = text.trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  if (!raw || isResumePresent(raw)) return null;

  const numeric = raw.match(/^(\d{4})(?:[年./-](\d{1,2})(?:[月./-](\d{1,2})日?)?)?月?$/);
  if (numeric) {
    return fromParts(Number(numeric[1]), numeric[2] ? Number(numeric[2]) : undefined, numeric[3] ? Number(numeric[3]) : undefined);
  }

  const monthFirst = raw.match(/^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{4})$/i);
  if (monthFirst) {
    const month = MONTH_NAME[monthFirst[1]!.toLowerCase().replace(/\.$/, '')];
    return month ? fromParts(Number(monthFirst[2]), month) : null;
  }

  const yearFirst = raw.match(/^(\d{4})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?$/i);
  if (yearFirst) {
    const month = MONTH_NAME[yearFirst[2]!.toLowerCase().replace(/\.$/, '')];
    return month ? fromParts(Number(yearFirst[1]), month) : null;
  }

  return null;
}

/** Shared token for range matching: numeric or English month-year. */
export const RESUME_DATE_TOKEN = String.raw`(?:\d{4}(?:[年./-]\d{1,2}(?:[月./-]\d{1,2}日?)?月?)?|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{4}|\d{4}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?)`;

export const RESUME_PRESENT_TOKEN = String.raw`至今|现在|present|current|expected`;

export const RESUME_DATE_RANGE = new RegExp(
  `(?<!\\d)(${RESUME_DATE_TOKEN})\\s*(?:至|到|[~～—–−-]|\\bto\\b)\\s*(${RESUME_DATE_TOKEN}|${RESUME_PRESENT_TOKEN})(?!\\d)`,
  'i',
);
