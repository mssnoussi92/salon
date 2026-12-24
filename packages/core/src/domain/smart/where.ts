// From what the household keeps to what one index is asked (US-64; DESIGN.md §2), pure.
import type { SmartFilter, SmartWhere, SmartYears } from './types.ts';

function rangeOf(years: SmartYears, thisYear: number): Pick<SmartWhere, 'yearFrom' | 'yearTo'> {
  // No end: a film dated next year is among the newest, not a mistake to hide.
  if ('last' in years) return { yearFrom: thisYear - years.last };
  return {
    ...(years.from === undefined ? {} : { yearFrom: years.from }),
    ...(years.to === undefined ? {} : { yearTo: years.to }),
  };
}

/** `leaveOut` isn't in it: it becomes category IDs, account by account (`categoriesLeftOut`). */
export function whereOf(filter: SmartFilter, thisYear: number): SmartWhere {
  const { ratingMin, years, languages, genres } = filter;
  return {
    ...(ratingMin === undefined ? {} : { ratingMin }),
    ...(years === undefined ? {} : rangeOf(years, thisYear)),
    ...(languages === undefined ? {} : { languages }),
    ...(genres === undefined ? {} : { genres }),
  };
}
