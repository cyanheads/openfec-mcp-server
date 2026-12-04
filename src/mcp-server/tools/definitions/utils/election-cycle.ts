/**
 * @fileoverview Election-cycle helpers shared by the tools, resources, and prompts
 * that take a `cycle`. FEC names each two-year cycle for its even closing year;
 * Schedule A/B/E are large enough that an unscoped query times out upstream, so
 * the tools that page them fall back to the current cycle when none is given.
 * An election period spans one to three cycles by office, which OpenFEC's
 * `election_full` aggregates read as one.
 * @module src/mcp-server/tools/definitions/utils/election-cycle
 */

/** Derive the current two-year election cycle (always even). */
export const currentCycle = (): number => {
  const year = new Date().getFullYear();
  return year % 2 === 0 ? year : year + 1;
};

/** A caller's `cycle` after mapping, with the sentence that discloses a mapping. */
export interface EvenCycle {
  cycle: number | undefined;
  /** Set only when an odd year was mapped to its containing even cycle. */
  notice?: string;
}

/**
 * Map an odd integer year to the even cycle that contains it (2023 → 2024).
 * Upstream never maps odd years itself: it answers them with a 404, a 422, or no
 * rows. Even, non-integer, and absent values pass through with no notice.
 */
export const toEvenCycle = (cycle: number | undefined): EvenCycle => {
  if (cycle === undefined || !Number.isInteger(cycle) || cycle % 2 === 0) return { cycle };
  const mapped = cycle + 1;
  return {
    cycle: mapped,
    notice: `Cycle ${cycle} maps to ${mapped}: FEC cycles are named for their even closing year, and ${mapped} covers January ${mapped - 1} – December ${mapped}.`,
  };
};

/** A caller's `cycle` carried as text, as a URI segment or prompt argument is, after mapping. */
export interface EvenCycleText {
  cycle: string | undefined;
  /** Set only when an odd year was mapped to its containing even cycle. */
  notice?: string;
}

/**
 * {@link toEvenCycle} for text: a plain digit string maps like its number, and
 * any other value is returned as written, for the upstream or the reader to judge.
 */
export const toEvenCycleText = (cycle: string | undefined): EvenCycleText => {
  const mapped = toEvenCycle(
    cycle !== undefined && /^\d+$/.test(cycle) ? Number(cycle) : undefined,
  );
  return mapped.notice ? { cycle: String(mapped.cycle), notice: mapped.notice } : { cycle };
};

/**
 * Applied when a caller leaves `election_full` unset: OpenFEC's own default,
 * sent and echoed so the response names the period it read.
 */
export const ELECTION_FULL_DEFAULT = true;

/** Two-year cycles in one election period: a Senate term's six years, a presidential term's four, a House term's two. */
const PERIOD_CYCLES = { H: 1, P: 2, S: 3 } as const;

/** An FEC office: H (House), S (Senate), P (President). */
export type FecOffice = keyof typeof PERIOD_CYCLES;

/** A lone office letter, or a candidate ID, whose first letter names its office. */
const OFFICE_RE = /^([HSP])(?:[0-9A-Z]{8})?$/i;

/**
 * The office an office code or a candidate ID's prefix names (`S8GA00180` → S),
 * or undefined for any other value, which names none.
 */
export const officeOf = (value: string): FecOffice | undefined => {
  const letter = OFFICE_RE.exec(value)?.[1]?.toUpperCase();
  return letter === 'H' || letter === 'S' || letter === 'P' ? letter : undefined;
};

/**
 * The two-year cycles of the election period closing in `electionYear`, oldest
 * first — Senate C-4, C-2, C; President C-2, C; House C — which OpenFEC's
 * `election_full` Schedule E aggregates read as one.
 */
export const electionPeriodCycles = (office: FecOffice, electionYear: number): number[] => {
  const span = PERIOD_CYCLES[office];
  return Array.from({ length: span }, (_, i) => electionYear - 2 * (span - 1 - i));
};
