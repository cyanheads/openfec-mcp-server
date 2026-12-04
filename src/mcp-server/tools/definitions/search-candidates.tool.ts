/**
 * @fileoverview Tool for searching and retrieving FEC candidate records.
 * Supports full-text search, single-candidate lookup by ID, and optional
 * financial totals merging from the /candidates/totals/ endpoint.
 * @module mcp-server/tools/definitions/search-candidates.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  CALL_DEADLINE_MS,
  countdown,
  getOpenFecService,
} from '@/services/openfec/openfec-service.js';
import type { FecParams } from '@/services/openfec/types.js';
import { validatePartyCode, validateStateCode } from './utils/code-validators.js';
import { ELECTION_FULL_DEFAULT, toEvenCycle } from './utils/election-cycle.js';
import {
  buildSearchCriteria,
  describeExhaustedPosition,
  exhaustedPage,
  fmtTotal,
  formatEmptyResult,
  formatExhaustedResult,
  formatSearchCriteria,
  headerText,
  PaginationSchema,
  renderRecord,
  SearchCriteriaSchema,
  str,
  toPagination,
} from './utils/format-helpers.js';
import { validateCandidateId } from './utils/id-validators.js';
import { dropEmptyFields } from './utils/trim-schedule-row.js';

/** Fields a candidate's record header shows, left out of its field lines. */
const HEADER_KEYS: ReadonlySet<string> = new Set(['candidate_id', 'name']);
/** A totals row's link to its candidate, which the candidate header already shows. */
const TOTALS_SKIP_KEYS: ReadonlySet<string> = new Set(['candidate_id']);

/** A candidate's record header, `**NAME** (ID)` or whichever of the two it has, encoded for one line. */
function candidateHeader(candidate: Record<string, unknown>): string {
  const id = str(candidate, 'candidate_id');
  const name = str(candidate, 'name');
  return `**${headerText(name || id)}**${name && id ? ` (${headerText(id)})` : ''}`;
}

/**
 * The line opening one totals row under its candidate, naming the period the
 * row covers and its coverage dates, encoded:
 * `— Financial Totals (full election 2026: 2021-01-01 – 2026-10-14) —` for an
 * `is_election` row, `(two-year cycle 2024: 2023-01-01 – 2024-12-31)` for a
 * two-year one. A value OpenFEC left null reads `unknown`.
 */
function totalsHeader(totals: Record<string, unknown>): string {
  /** The first of `keys` the row carries, encoded for one line. */
  const field = (...keys: string[]): string => {
    const value = keys
      .map((key) => totals[key])
      .find((v) => typeof v === 'number' || typeof v === 'string');
    return value === undefined ? 'unknown' : headerText(String(value));
  };
  const period =
    totals.is_election === true
      ? `full election ${field('election_year', 'cycle')}`
      : totals.is_election === false
        ? `two-year cycle ${field('cycle')}`
        : `cycle ${field('cycle')}, period unknown`;
  return `— Financial Totals (${period}: ${field('coverage_start_date')} – ${field('coverage_end_date')}) —`;
}

/** The years a candidate record lists in `election_years`, as the no-row sentence names them. */
function electionYearsLabel(candidate: Record<string, unknown>): string {
  const years = candidate.election_years;
  return Array.isArray(years) && years.length > 0
    ? `election years ${years.join(', ')}`
    : 'no election years on its record';
}

/**
 * The sentence naming each candidate a complete totals walk found no row for,
 * in the period asked. OpenFEC files a full-election row only under one of the
 * candidate's election years, so a full-election miss lists the years on each
 * candidate's record and points at them and at `election_full: false`.
 */
function missingTotalsSentence(
  missing: readonly Record<string, unknown>[],
  scope: { cycle: number | undefined; electionYear: number | undefined; electionFull: boolean },
): string {
  const period = [
    scope.cycle === undefined ? '' : `cycle ${scope.cycle}`,
    scope.electionYear === undefined ? '' : `election year ${scope.electionYear}`,
  ]
    .filter(Boolean)
    .join(' and ');
  const where = period ? ` for ${period}` : ' on file';
  if (!scope.electionFull) {
    const ids = missing.map((c) => str(c, 'candidate_id')).join(', ');
    return `No two-year financial totals row${where}: ${ids}.`;
  }
  const named = missing
    .map((c) => `${str(c, 'candidate_id')} (${electionYearsLabel(c)})`)
    .join(', ');
  const pointer = period
    ? "OpenFEC files full-election totals only under one of a candidate's election years, covering the whole period that year closes: pass one of those years as cycle, or election_full: false for the two-year cycle's own totals."
    : 'Pass election_full: false to read two-year cycle rows instead.';
  return `No full-election financial totals row${where}: ${named}. ${pointer}`;
}

/**
 * Disclosed when the totals walk ends before reading every candidate. The walk
 * reads candidates whole, one after another, so a candidate shown with totals
 * has all of them, and one shown without may be one it never reached. It
 * reports only that it stopped, not why, so the notice names every way it
 * stops early.
 */
const TOTALS_INCOMPLETE_NOTICE =
  "Financial totals are incomplete: the totals read stopped before every candidate's totals were read (this call's 50-second budget ran out, a later totals request failed, or one page held no candidate's totals whole), so a candidate shown without financial totals may still have them on file. Narrow the request — a smaller per_page, a cycle or election_year, or a single candidate_id — to read every row.";
const DIRECT_ID_INPUTS = [
  'candidate_id',
  'include_totals',
  'cycle',
  'election_year',
  'election_full',
] as const;
const DIRECT_ID_INPUTS_WITHOUT_TOTALS = ['candidate_id', 'include_totals'] as const;
const TOTALS_ONLY_INPUTS = ['cycle', 'election_year', 'election_full'] as const;
const SEARCH_ONLY_INPUTS = [
  'query',
  'state',
  'district',
  'office',
  'party',
  'incumbent_challenge',
  'candidate_status',
  'has_raised_funds',
  'page',
  'per_page',
] as const;

export const searchCandidates = tool('openfec_search_candidates', {
  description:
    'Find federal candidates by name, state, office, party, or cycle. Retrieve a specific candidate by FEC ID with financial totals. Candidate IDs start with H (House), S (Senate), or P (President) followed by exactly eight letters or digits.',
  annotations: { readOnlyHint: true, idempotentHint: true },

  errors: [
    {
      reason: 'candidate_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Single-candidate lookup by candidate_id returned no record',
      recovery:
        'Verify the candidate_id format (H/S/P + eight letters or digits) or drop it and search by name, state, or cycle.',
    },
    {
      reason: 'inputs_not_applicable_to_id_lookup',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A direct candidate_id lookup includes search-only inputs, or totals-only scope while include_totals is false',
      recovery:
        'Remove the named inputs. To use cycle, election_year, or election_full on a direct lookup, set include_totals to true; otherwise drop candidate_id and use search filters.',
    },
    {
      reason: 'election_full_without_totals',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A search without candidate_id sets election_full while include_totals is false or omitted',
      recovery:
        'Set include_totals to true to read the totals for that period, or drop election_full.',
    },
  ],

  input: z.object({
    query: z.string().optional().describe('Full-text candidate name search.'),
    candidate_id: z
      .string()
      .optional()
      .describe(
        'FEC candidate ID: H, S, or P followed by exactly eight letters or digits (e.g., P00003392, H2CO07170). Get IDs from openfec_search_candidates results. When provided, returns a single candidate with full detail.',
      ),
    state: z.string().optional().describe('Two-letter US state code (e.g., AZ, CA).'),
    district: z.string().optional().describe('Two-digit district number for House candidates.'),
    office: z
      .enum(['H', 'S', 'P'])
      .optional()
      .describe('Filter by office: H=House, S=Senate, P=President.'),
    party: z
      .string()
      .optional()
      .describe('Party code as OpenFEC files it, up to three characters (e.g., DEM, REP, LIB, W).'),
    cycle: z
      .number()
      .optional()
      .describe(
        "Two-year election cycle (e.g., 2024); an odd year maps to the even cycle that contains it. For the financial totals, election_full decides what it reads: true (the default) reads the full election period closing in this year, which has a row only when it is one of the candidate's election years; false reads this two-year cycle alone.",
      ),
    election_year: z.number().optional().describe('Specific election year the candidate ran in.'),
    incumbent_challenge: z
      .enum(['I', 'C', 'O'])
      .optional()
      .describe('Incumbent status: I=incumbent, C=challenger, O=open seat.'),
    candidate_status: z
      .enum(['C', 'F', 'N', 'P'])
      .optional()
      .describe('Candidate status: C=present, F=future, N=not yet, P=prior.'),
    has_raised_funds: z
      .boolean()
      .optional()
      .describe('Only candidates whose committee has received receipts.'),
    include_totals: z
      .boolean()
      .optional()
      .describe(
        'Include financial totals (receipts, disbursements, cash on hand). Defaults to true when fetching by candidate_id.',
      ),
    election_full: z
      .boolean()
      .optional()
      .describe(
        'Period of the financial totals. true (applied when totals are read and this is omitted) returns one row per election covering its full election period — six years for a Senate candidate, four for a presidential one, two for a House one — filed under the election year that closes it. false returns one row per two-year cycle. Read only with totals: set include_totals, or look up a candidate_id, which reads them by default. Carries no schema default, so an explicit value is distinguishable from an omission.',
      ),
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('Search-results page number (1-indexed). Defaults to 1 on the search path.'),
    per_page: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe('Search results per page. Defaults to 20 on the search path.'),
  }),

  output: z.object({
    candidates: z
      .array(
        z
          .looseObject({})
          .describe(
            'Candidate record; common keys include candidate_id, name, party, state, office, and cycles.',
          ),
      )
      .describe('Candidate result set; one record per match.'),
    totals: z
      .array(
        z
          .looseObject({})
          .describe(
            "Financial totals row for a candidate's committees: is_election true marks a full-election row, named by election_year; false a two-year row, named by cycle. coverage_start_date and coverage_end_date bound the activity it sums.",
          ),
      )
      .optional()
      .describe(
        'Financial totals (receipts, disbursements, cash_on_hand_end_period) when include_totals is true. Under election_full true (the default), one row per candidate per election, covering its full election period (is_election true); under election_full false, one row per candidate per two-year cycle (is_election false).',
      ),
    pagination: PaginationSchema,
    search_criteria: SearchCriteriaSchema,
  }),

  enrichment: {
    totalCount: z.number().describe('Total matching candidates before pagination.'),
    notice: z
      .string()
      .optional()
      .describe(
        "Guidance when the response needs context: which even cycle an odd cycle input mapped to, how to broaden a search that matched nothing, which requested position ran out when candidates did match, that the financial totals are incomplete and how to read the rest, or which candidates have no totals row for the period asked — under election_full true a row exists only for one of a candidate's election years, so it lists those years and names election_full: false for the two-year cycle.",
      ),
  },

  async handler(input, ctx) {
    const fec = getOpenFecService();
    /**
     * One budget spans the candidate read and the totals walk, so the call
     * settles before an MCP client's 60 s request timeout (decisions 24 and 25).
     */
    const remainingMs = countdown(CALL_DEADLINE_MS);
    /** Upstream answers an odd cycle with no rows, so every read uses the even cycle containing it. */
    const { cycle, notice: cycleNotice } = toEvenCycle(input.cycle);

    if (input.candidate_id) validateCandidateId(input.candidate_id);

    const shouldIncludeTotals = input.include_totals ?? !!input.candidate_id;
    /**
     * Sent and echoed whenever totals are read: upstream applies the same
     * default silently, which reads a Senate or presidential candidate's whole
     * election period under a cycle the caller reads as two years.
     */
    const electionFull = shouldIncludeTotals
      ? (input.election_full ?? ELECTION_FULL_DEFAULT)
      : undefined;

    let candidateResult: Awaited<ReturnType<typeof fec.getCandidate>>;
    let effectiveCriteria: Record<string, unknown>;

    if (input.candidate_id) {
      const inapplicableInputs = [
        ...SEARCH_ONLY_INPUTS.filter((field) => input[field] !== undefined),
        ...(shouldIncludeTotals
          ? []
          : TOTALS_ONLY_INPUTS.filter((field) => input[field] !== undefined)),
      ];
      if (inapplicableInputs.length > 0) {
        throw ctx.fail(
          'inputs_not_applicable_to_id_lookup',
          `A direct candidate_id lookup cannot apply ${inapplicableInputs.join(', ')}.`,
          {
            inapplicable_inputs: inapplicableInputs,
            supported_inputs: [
              ...(shouldIncludeTotals ? DIRECT_ID_INPUTS : DIRECT_ID_INPUTS_WITHOUT_TOTALS),
            ],
          },
        );
      }

      // Single candidate lookup
      ctx.log.info('Fetching candidate by ID', { candidate_id: input.candidate_id });
      candidateResult = await fec.getCandidate(input.candidate_id, ctx, {
        deadlineMs: remainingMs(),
      });
      effectiveCriteria = buildSearchCriteria({
        candidate_id: input.candidate_id,
        include_totals: shouldIncludeTotals,
        ...(shouldIncludeTotals
          ? { cycle, election_year: input.election_year, election_full: electionFull }
          : {}),
      });
    } else {
      // Search with filters
      /** `cycle` and `election_year` also filter candidates; `election_full` only shapes totals. */
      if (input.election_full !== undefined && !shouldIncludeTotals) {
        throw ctx.fail(
          'election_full_without_totals',
          'election_full selects the period of the financial totals, which this search reads only with include_totals: true.',
          { field: 'election_full', value: input.election_full },
        );
      }
      /** `/candidates/` reads a leading `-` as exclude; it has no `other` state. */
      if (input.state) validateStateCode('state', input.state, { exclusion: true });
      if (input.party) validatePartyCode('party', input.party, { exclusion: true });
      const page = input.page ?? 1;
      const perPage = input.per_page ?? 20;
      const params: FecParams = {
        q: input.query,
        state: input.state,
        district: input.district,
        office: input.office,
        party: input.party,
        cycle,
        election_year: input.election_year,
        incumbent_challenge: input.incumbent_challenge,
        candidate_status: input.candidate_status,
        has_raised_funds: input.has_raised_funds,
        page,
        per_page: perPage,
      };
      ctx.log.info('Searching candidates', { query: input.query, state: input.state, cycle });
      candidateResult = await fec.searchCandidates(params, ctx, { deadlineMs: remainingMs() });
      effectiveCriteria = buildSearchCriteria({
        ...input,
        cycle,
        include_totals: shouldIncludeTotals,
        election_full: electionFull,
        page,
        per_page: perPage,
      });
    }

    const candidates = (candidateResult.results as Record<string, unknown>[]).map(dropEmptyFields);

    if (input.candidate_id && candidates.length === 0) {
      throw ctx.fail('candidate_not_found', `Candidate ${input.candidate_id} not found.`, {
        candidate_id: input.candidate_id,
      });
    }

    // Fetch financial totals if requested
    let totals: Record<string, unknown>[] | undefined;
    let totalsComplete = true;
    /** Candidates a complete walk read no totals row for. */
    let missingTotals: Record<string, unknown>[] = [];
    if (electionFull !== undefined && candidates.length > 0) {
      const requestedIds = input.candidate_id
        ? [input.candidate_id]
        : candidates.map((c) => str(c, 'candidate_id')).filter(Boolean);

      ctx.log.info('Fetching candidate totals', { candidate_ids: requestedIds.length, cycle });
      const walk = await fec.getAllCandidateTotals(
        {
          // The API accepts repeated candidate_id params (?candidate_id=X&candidate_id=Y)
          candidate_id: requestedIds,
          cycle,
          election_year: input.election_year,
          election_full: electionFull,
        },
        ctx,
        { deadlineMs: remainingMs() },
      );
      totals = walk.results.map(dropEmptyFields);
      totalsComplete = walk.complete;
      if (!totalsComplete) {
        ctx.log.warning('Candidate totals walk ended before reading every page', {
          candidate_ids: requestedIds.length,
          rows_read: totals.length,
        });
      } else {
        /** OpenFEC answers with the IDs it filtered on upper-cased. */
        const withTotals = new Set(totals.map((t) => str(t, 'candidate_id').toUpperCase()));
        missingTotals = candidates.filter((c) => {
          const id = str(c, 'candidate_id').toUpperCase();
          return id !== '' && !withTotals.has(id);
        });
      }
    }

    ctx.enrich.total(candidateResult.pagination.count);
    /** `notice` is last-wins, so every sentence this page earns goes out in one call. */
    const notices = cycleNotice ? [cycleNotice] : [];
    const exhausted = exhaustedPage(candidateResult.pagination, candidates.length);
    if (exhausted) {
      notices.push(describeExhaustedPosition(exhausted));
    } else if (candidates.length === 0) {
      notices.push(
        'No candidates matched. Try a partial name, remove filters like state or office, or check a different election cycle.',
      );
    } else if (!totalsComplete) {
      notices.push(TOTALS_INCOMPLETE_NOTICE);
    } else if (electionFull !== undefined && missingTotals.length > 0) {
      notices.push(
        missingTotalsSentence(missingTotals, {
          cycle,
          electionYear: input.election_year,
          electionFull,
        }),
      );
    }
    if (notices.length > 0) ctx.enrich.notice(notices.join(' '));

    return {
      candidates,
      totals,
      pagination: toPagination(candidateResult.pagination),
      search_criteria: effectiveCriteria,
    };
  },

  format(result) {
    if (result.candidates.length === 0) {
      const exhausted = exhaustedPage(result.pagination, 0);
      if (exhausted) return formatExhaustedResult(result.search_criteria, exhausted);
      return formatEmptyResult(
        result.search_criteria,
        'Try broadening your search — use a partial name, remove filters like state or office, or check a different election cycle.',
      );
    }

    /** One candidate has one totals row per cycle — group, never overwrite. */
    const totalsMap = new Map<string, Record<string, unknown>[]>();
    for (const t of result.totals ?? []) {
      const id = str(t, 'candidate_id');
      if (!id) continue;
      const rows = totalsMap.get(id);
      if (rows) rows.push(t);
      else totalsMap.set(id, [t]);
    }

    const lines = result.candidates.map((c) => {
      let block = candidateHeader(c);
      const fields = renderRecord(c, HEADER_KEYS);
      if (fields) block += `\n${fields}`;

      for (const t of totalsMap.get(str(c, 'candidate_id')) ?? []) {
        block += `\n  ${totalsHeader(t)}`;
        const totalsFields = renderRecord(t, TOTALS_SKIP_KEYS);
        if (totalsFields) block += `\n${totalsFields}`;
      }

      return block;
    });

    const { page, pages, count, per_page, count_is_approximate } = result.pagination;
    lines.push(
      `\n---\nPage ${page} of ${pages} · ${fmtTotal(count, count_is_approximate)} · ${per_page} per page`,
    );

    const criteria = formatSearchCriteria(result.search_criteria);
    if (criteria) lines.push(criteria);

    return [{ type: 'text', text: lines.join('\n\n') }];
  },
});
