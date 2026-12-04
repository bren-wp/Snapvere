// Snapvere by Brendigo
import type { DuplicateReport } from "./types";

export interface DuplicateProgress {
  candidates: number;
  checked: number;
  unavailable: number;
  matches: number;
}

/** Keep cumulative counts without retaining an unbounded list of media. */
export function advanceDuplicateProgress(previous: DuplicateProgress | null, report: DuplicateReport): DuplicateProgress {
  const offset = previous ? previous.checked + previous.unavailable : 0;
  const end = report.offset + report.checked + report.unavailable;
  if (![report.candidates, report.offset, report.checked, report.unavailable].every(n => Number.isSafeInteger(n) && n >= 0)
    || report.offset !== offset
    || (previous !== null && previous.candidates !== report.candidates)
    || report.matches.length > report.checked
    || end > report.candidates
    || (report.next ? report.next.offset !== end || end <= offset || end >= report.candidates : end !== report.candidates)) {
    throw new Error("Invalid duplicate scan progress");
  }
  return {
    candidates: report.candidates,
    checked: (previous?.checked ?? 0) + report.checked,
    unavailable: (previous?.unavailable ?? 0) + report.unavailable,
    matches: (previous?.matches ?? 0) + report.matches.length,
  };
}
