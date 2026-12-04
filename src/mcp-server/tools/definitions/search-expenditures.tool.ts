/**
 * @fileoverview Search independent expenditures (Schedule E) — outside spending
 * by Super PACs, party committees, and other groups supporting or opposing
 * federal candidates. Key dataset for tracking outside money in elections.
 * @module mcp-server/tools/definitions/search-expenditures.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  cursorQuery,
  decodeCursor,
  getOpenFecService,
} from '@/services/openfec/openfec-service.js';
import type { FecParams } from '@/services/openfec/types.js';
import { validatePartyCode, validateStateCode } from './utils/code-validators.js';
import {
  currentCycle,
  ELECTION_FULL_DEFAULT,
  electionPeriodCycles,
  officeOf,
  toEvenCycle,
} from './utils/election-cycle.js';
import {
  approximateCount,
  buildSearchCriteria,
  describeExhaustedPosition,
  exhaustedPage,
  exhaustedSchedule,
  fmtTotal,
  formatEmptyResult,
  formatExhaustedResult,
  formatSearchCriteria,
  headerText,
  itemizedPageNotice,
  PaginationSchema,
  renderRecord,
  SearchCriteriaSchema,
  toPagination,
} from './utils/format-helpers.js';
import { validateCandidateId, validateCommitteeId } from './utils/id-validators.js';
import { validateScheduleRanges } from './utils/range-validators.js';
import { markRowKinds } from './utils/row-kinds.js';
import {
  COMMITTEES,
  CommitteeMapSchema,
  committeeRenderers,
  formatCommitteeMaps,
  formatHoistedCommittee,
  HoistedCommitteeSchema,
  trimScheduleRows,
} from './utils/trim-schedule-row.js';

/** Expand S/O indicator to a readable label. */
const supportOpposeLabel = (code: unknown) =>
  code === 'S' ? 'SUPPORT' : code === 'O' ? 'OPPOSE' : String(code ?? '');

/** Fields a row's header shows, left out of its field lines. */
const ROW_HEADER_KEYS: ReadonlySet<string> = new Set([
  'candidate_name',
  'support_oppose_indicator',
]);

/**
 * A by_candidate row OpenFEC's full-election aggregate names no spender on:
 * the spender has no committee record in the election cycle. Itemized rows
 * always name their filer, and their nulls are dropped before format().
 */
const isUnnamedSpender = (row: Record<string, unknown>): boolean => row.committee_id === null;

/**
 * A row's header, `**[SUPPORT] NAME**` plus a marker for each kind of row not
 * to be summed and for a row naming no spender, every upstream value encoded
 * for one line.
 */
function expenditureHeader(row: Record<string, unknown>): string {
  const indicator = headerText(supportOpposeLabel(row.support_oppose_indicator));
  const candidate = headerText(String(row.candidate_name ?? row.candidate_id ?? 'Unknown'));
  const header = markRowKinds(`**[${indicator}] ${candidate}**`, row);
  return isUnnamedSpender(row) ? `${header} · spender not named by OpenFEC` : header;
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/**
 * The sentence for a full-election by_candidate page holding rows that name no
 * spender: how many and how much, why, and the `election_full: false` reads that
 * name them — one per two-year cycle of each row's election period, whose
 * cycles follow from the office its candidate_id (or the request's
 * candidate_office) names and the election in its own `cycle`. Naming the
 * spenders in the server would take every page of every cycle, so the caller
 * gets the calls instead.
 */
function unnamedSpenderSentence(
  rows: readonly Record<string, unknown>[],
  request: {
    candidate_id?: string | undefined;
    candidate_office?: string | undefined;
    support_oppose?: string | undefined;
    cycle: number | undefined;
  },
): string | undefined {
  const unnamed = rows.filter(isUnnamedSpender);
  if (unnamed.length === 0) return;
  const sum = unnamed.reduce((total, row) => total + Number(row.total), 0);
  /** Distinct reads in first-seen order: a race page lists each candidate once per election. */
  const reads = new Set<string>();
  for (const row of unnamed) {
    const id = typeof row.candidate_id === 'string' ? row.candidate_id : request.candidate_id;
    const office =
      (id ? officeOf(id) : undefined) ??
      (request.candidate_office ? officeOf(request.candidate_office) : undefined);
    const election = typeof row.cycle === 'number' ? row.cycle : request.cycle;
    const cycles =
      office === undefined
        ? 'cycles unknown: its office is not established'
        : election === undefined
          ? 'cycles unknown: the row names no election cycle'
          : `cycle ${electionPeriodCycles(office, election).join(', ')}`;
    reads.add(`${id ? `candidate_id: ${JSON.stringify(id)}` : 'candidate_id unknown'} (${cycles})`);
  }
  const call = [
    'mode: "by_candidate"',
    'election_full: false',
    ...(request.support_oppose
      ? [`support_oppose: ${JSON.stringify(request.support_oppose)}`]
      : []),
  ].join(', ');
  return `${unnamed.length} of ${rows.length} rows on this page, totaling ${usd.format(sum)}, name no spender (committee_id and committee_name are null): OpenFEC's full-election aggregate leaves out a spender with no committee record in the election cycle, such as one that terminated before it. The two-year reads of the period name each one: ${call}, one call per cycle for ${[...reads].join('; ')}.`;
}

const modes = ['itemized', 'by_candidate'] as const;

/**
 * `/schedules/schedule_e/by_candidate/` spells the office out where the itemized
 * endpoint uses a single letter, and rejects the letter form with a 422.
 */
const BY_CANDIDATE_OFFICE: Record<'H' | 'S' | 'P', string> = {
  H: 'house',
  S: 'senate',
  P: 'president',
};

/** Applied when the caller leaves `most_recent` unset in itemized mode. */
const MOST_RECENT_DEFAULT = true;

/**
 * Inputs the itemized Schedule E endpoint accepts and `/by_candidate/` does
 * not. Sending one in by_candidate mode used to drop it silently, returning an
 * unnarrowed result set that looks like an answer to the narrowed question.
 */
const ITEMIZED_ONLY_INPUTS = [
  'payee_name',
  'candidate_party',
  'min_date',
  'max_date',
  'min_amount',
  'max_amount',
  'is_notice',
  'most_recent',
  'sort',
  'cursor',
] as const;

/** What `/by_candidate/` does accept — quoted in the rejection. */
const BY_CANDIDATE_INPUTS =
  'committee_id, candidate_id, support_oppose, candidate_office, candidate_office_state, candidate_office_district, cycle, election_full, mode, page, per_page';
const ITEMIZED_INPUTS = [
  'mode',
  'committee_id',
  'candidate_id',
  'support_oppose',
  'payee_name',
  'candidate_office',
  'candidate_office_state',
  'candidate_office_district',
  'candidate_party',
  'cycle',
  'min_date',
  'max_date',
  'min_amount',
  'max_amount',
  'is_notice',
  'most_recent',
  'sort',
  'per_page',
  'cursor',
] as const;

/** The by_candidate scope inputs itemized mode also takes, in the order the notice names them. */
const NOTICE_FOLLOW_UP_SCOPE = [
  'committee_id',
  'candidate_id',
  'support_oppose',
  'candidate_office',
  'candidate_office_state',
  'candidate_office_district',
  'cycle',
] as const;

/** by_candidate inputs that itemized mode rejects (`inputs_not_applicable_to_mode`). */
const BY_CANDIDATE_ONLY_INPUTS = ['page', 'election_full'] as const;

type NoticeFollowUpScope = {
  readonly [K in (typeof NOTICE_FOLLOW_UP_SCOPE)[number]]?: string | number | undefined;
} & { readonly [K in (typeof BY_CANDIDATE_ONLY_INPUTS)[number]]?: number | boolean | undefined };

/**
 * `/by_candidate/` sums periodic-report rows only — OpenFEC leaves 24/48-hour
 * notices out so one buy is not counted twice — so in the current cycle,
 * spending a committee has filed only on a notice is missing from its total. A
 * past cycle's notices have all reappeared on reports, so it has no such gap.
 * A caller replaying the named call over its by_candidate arguments would keep
 * `page` or `election_full`, which itemized mode rejects, so the sentence names
 * the ones the caller passed as inputs to leave out.
 */
const noticeGapSentence = (input: NoticeFollowUpScope): string => {
  const call = [
    'mode: "itemized"',
    'is_notice: true',
    ...NOTICE_FOLLOW_UP_SCOPE.filter((key) => input[key] !== undefined && input[key] !== '').map(
      (key) => `${key}: ${JSON.stringify(input[key])}`,
    ),
  ];
  const drop = BY_CANDIDATE_ONLY_INPUTS.filter((key) => input[key] !== undefined);
  const without =
    drop.length > 0 ? `, without ${drop.join(' or ')}, which itemized mode rejects` : '';
  return `by_candidate totals come from periodic reports only, so spending a committee has reported so far only on a 24/48-hour notice is missing from them. Find it with ${call.join(', ')}${without} — the notices dated after a spender's last periodic report are what its total lacks.`;
};

/** Empty by_candidate page in a past cycle, where every notice is already on a report. */
const BY_CANDIDATE_NO_MATCH =
  'No expenditures by candidate matched. Not every race draws outside spending; if you expected rows, check the cycle and the candidate_id or race scope.';

/** Empty by_candidate page in the current cycle — the notice gap sentence follows it. */
const BY_CANDIDATE_NONE_REPORTED =
  'No periodic report lists independent expenditures in this scope.';

/** `format()` hint for an empty by_candidate page; the notice adds the current-cycle lead. */
const BY_CANDIDATE_EMPTY_HINT =
  'by_candidate counts spending from periodic reports only, and not every race draws outside spending. If you expected rows, check the cycle and the candidate_id or race scope.';

export const searchExpenditures = tool('openfec_search_expenditures', {
  description:
    'Search independent expenditures (Schedule E) — outside spending supporting or opposing federal candidates. Covers Super PACs, party committees, and other groups. Use itemized mode for individual expenditure records, or by_candidate for aggregated totals per candidate; by_candidate needs either a candidate_id or a full race scope (candidate_office alone for President, plus candidate_office_state for Senate, plus candidate_office_district as well for House).',
  annotations: { readOnlyHint: true, idempotentHint: true },

  errors: [
    {
      reason: 'by_candidate_requires_scope',
      code: JsonRpcErrorCode.ValidationError,
      when: 'by_candidate mode invoked without a candidate_id and without a full race scope',
      recovery:
        'Pass a candidate_id (find one with openfec_search_candidates), or scope a whole race: candidate_office=P on its own, candidate_office=S with candidate_office_state, or candidate_office=H with both candidate_office_state and candidate_office_district.',
    },
    {
      reason: 'itemized_only_filters_in_aggregate_mode',
      code: JsonRpcErrorCode.ValidationError,
      when: 'An itemized-only filter (payee_name, candidate_party, a date or amount bound, is_notice, most_recent, sort, cursor) was supplied alongside mode by_candidate, which cannot apply it',
      recovery: `Re-run with mode "itemized" to filter by payee, party, date range, amount, or notice status, or drop the named inputs to keep the per-candidate aggregate. by_candidate accepts only ${BY_CANDIDATE_INPUTS}.`,
    },
    {
      reason: 'inputs_not_applicable_to_mode',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Itemized mode receives an explicit page number or election_full, neither of which its keyset endpoint can apply',
      recovery:
        'Remove page and election_full. Navigate itemized results with per_page plus cursor, and use mode "by_candidate" for totals over a full election period.',
    },
  ],

  input: z.object({
    mode: z
      .enum(modes)
      .default('itemized')
      .describe(
        'Query mode. "itemized" returns individual expenditure records (keyset pagination). "by_candidate" returns aggregated totals per candidate by committee (page-based), largest total first.',
      ),
    committee_id: z
      .string()
      .optional()
      .describe(
        'Spending committee ID (e.g., C00703975). Get IDs from openfec_search_committees results.',
      ),
    candidate_id: z
      .string()
      .optional()
      .describe(
        'Targeted candidate ID (e.g., P00003392). Get IDs from openfec_search_candidates results.',
      ),
    support_oppose: z
      .enum(['S', 'O'])
      .optional()
      .describe(
        'S = support, O = oppose. Filter by whether the expenditure supports or opposes the candidate.',
      ),
    payee_name: z.string().optional().describe('Full-text payee name search. Itemized only.'),
    candidate_office: z
      .enum(['H', 'S', 'P'])
      .optional()
      .describe(
        'Office of the targeted candidate: H=House, S=Senate, P=President. In by_candidate mode this scopes a whole race: P stands alone, S also needs candidate_office_state, H also needs candidate_office_state and candidate_office_district.',
      ),
    candidate_office_state: z
      .string()
      .optional()
      .describe(
        'Two-letter state code of the targeted race. Required alongside candidate_office=H or candidate_office=S in by_candidate mode; leave it off for candidate_office=P, whose aggregate rows carry no state and match nothing when one is supplied.',
      ),
    candidate_office_district: z
      .string()
      .optional()
      .describe(
        'Two-digit House district of the targeted race (e.g., "09"). Required alongside candidate_office=H and candidate_office_state in by_candidate mode; Senate and presidential rows carry no district and match nothing when one is supplied.',
      ),
    candidate_party: z
      .string()
      .optional()
      .describe(
        'Party code as OpenFEC files it, up to three characters (e.g., DEM, REP, LIB, W). Filters on the party of the targeted candidate. Itemized only — by_candidate rejects it, since the aggregate endpoint has no party filter.',
      ),
    cycle: z
      .number()
      .optional()
      .describe(
        'Two-year election cycle (e.g., 2024). An odd year maps to the even cycle that contains it. Itemized mode defaults to the current cycle when omitted — Schedule E spans all history and an unscoped scan times out upstream. Pass an explicit cycle to search an earlier period. In by_candidate mode the cycle names the election, and election_full decides whether the totals cover the full election period ending in it (4yr president, 6yr senate, 2yr house) or only this two-year cycle.',
      ),
    min_date: z
      .string()
      .optional()
      .describe('Earliest expenditure date (YYYY-MM-DD). Itemized only.'),
    max_date: z
      .string()
      .optional()
      .describe('Latest expenditure date (YYYY-MM-DD). Itemized only.'),
    min_amount: z
      .number()
      .optional()
      .describe('Minimum expenditure amount in dollars. Itemized only.'),
    max_amount: z
      .number()
      .optional()
      .describe('Maximum expenditure amount in dollars. Itemized only.'),
    is_notice: z
      .boolean()
      .optional()
      .describe(
        'Which Schedule E filings to read. Omitted returns both 24/48-hour notices and periodic-report rows, which overlap: most spending filed on a notice is reported again on the next periodic report of the same spender, so never add the two kinds together. false returns periodic-report rows only, which sum once memo entries (memo_code "X") are left out. true returns 24/48-hour notices only — the newest spending, filed before it reaches a periodic report. Itemized only.',
      ),
    most_recent: z
      .boolean()
      .optional()
      .describe(
        'Only the most recent version of amended filings. Itemized only — by_candidate rejects it. Defaults to true in itemized mode when omitted; pass false to see superseded versions of amended filings.',
      ),
    election_full: z
      .boolean()
      .optional()
      .describe(
        'by_candidate only: expand cycle to the full election period (4yr president, 6yr senate, 2yr house) instead of the two-year cycle alone. The full-election aggregate names no spender (committee_id null) for one with no committee record in the election cycle; the two-year reads name every spender. Defaults to true when omitted; itemized mode rejects it, since that endpoint has no such parameter. Carries no schema default, so an explicit value is distinguishable from an omission.',
      ),
    sort: z
      .enum([
        'expenditure_date',
        '-expenditure_date',
        'expenditure_amount',
        '-expenditure_amount',
        'office_total_ytd',
        '-office_total_ytd',
      ])
      .optional()
      .describe(
        'Sort field. A "-" prefix sorts descending: use "-expenditure_amount" for the largest outside spending first, since the ascending form leads with the most negative rows (corrections and voided entries). Itemized only; OpenFEC sorts by "-expenditure_date" when omitted.',
      ),
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'Page number (1-indexed) for by_candidate mode. Explicit page is rejected in itemized mode, which paginates with cursor. Defaults to 1 for by_candidate.',
      ),
    per_page: z.number().int().min(1).max(100).default(20).describe('Results per page.'),
    cursor: z
      .string()
      .optional()
      .describe(
        'Opaque pagination cursor from a previous response of this tool. Itemized mode only (keyset pagination). Valid only for an otherwise-identical call — changing any other argument, including sort, rejects the cursor; omit it to start over.',
      ),
  }),

  output: z.object({
    results: z
      .array(
        z
          .looseObject({})
          .describe(
            'Itemized independent expenditure record (mode=itemized) or per-candidate aggregate row (mode=by_candidate). On an itemized row, link_id is a string: the sub_id of the filing that reported the row, as openfec_search_filings returns it. Itemized rows carry is_notice — true for a 24/48-hour notice, false for a periodic-report row, and most notice spending reappears on the next periodic report — and memo_code, "X" (with memoed_subtotal true) on a memo entry, which itemizes or restates another row and sits outside report totals. Never add notice rows to report rows, or memo entries to any other row. A by_candidate row with committee_id null (and committee_name null) is real spending whose spender OpenFEC\'s full-election aggregate leaves unnamed, having no committee record in the election cycle; the notice names the election_full: false reads that name it.',
          ),
      )
      .describe(
        'Expenditure result set; itemized records or per-candidate aggregates depending on mode.',
      ),
    mode: z
      .enum(modes)
      .describe(
        'Query mode as the server resolved it. Row shapes differ by mode — itemized rows are individual expenditures, by_candidate rows are per-candidate totals — so read this rather than inferring the shape from the fields present.',
      ),
    committee: HoistedCommitteeSchema,
    committees: CommitteeMapSchema.describe(
      "Spending committees the itemized rows reference, keyed by each row's committee_id: every distinct spender once, in full, instead of a copy on each row. Present on itemized pages not scoped to one committee_id. A row whose record differs from its ID's entry (the same committee's record for another cycle) keeps its own. Absent when no row carries one.",
    ),
    next_cursor: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Pagination cursor for the next page of itemized results. Null when no more pages.',
      ),
    count: z
      .number()
      .optional()
      .describe(
        'Total matching independent expenditures (itemized mode). Check count_is_approximate before quoting it as a figure.',
      ),
    count_is_approximate: z
      .boolean()
      .optional()
      .describe(
        'True when OpenFEC reports count as an estimate rather than a tally, which it does on its highest-volume queries. Absent means the count is a tally.',
      ),
    pagination: PaginationSchema.optional().describe(
      'Page-based pagination info (by_candidate mode only).',
    ),
    search_criteria: SearchCriteriaSchema,
  }),

  enrichment: {
    totalCount: z.number().describe('Total matching expenditures or per-candidate aggregates.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance when the response needs context: that an odd cycle was mapped to the even cycle containing it, which the request and search_criteria then carry; how to broaden a search that matched nothing, which requested position ran out when expenditures did match, that the total is an estimate, how many rows on an itemized page that mixes them with other rows are 24/48-hour notices or memo entries and not to be summed with the rest, how many rows of a by_candidate page read with election_full true name no spender (committee_id null), their summed total, and the election_full: false calls, one per two-year cycle of the period, that name the spenders, or — by_candidate in the current cycle — that spending filed only on 24/48-hour notices is missing from the totals, with the itemized call that lists it. Several apply at once as sentences of one notice.',
      ),
  },

  async handler(input, ctx) {
    const fec = getOpenFecService();
    const mode = input.mode;

    if (input.candidate_id) validateCandidateId(input.candidate_id);
    if (input.committee_id) validateCommitteeId(input.committee_id);
    if (input.candidate_office_state) {
      /** `/schedules/schedule_e/` reads `other` and `-`; `/by_candidate/` matches the state exactly. */
      validateStateCode(
        'candidate_office_state',
        input.candidate_office_state,
        mode === 'itemized' ? { exclusion: true, other: true } : {},
      );
    }

    /** Both modes send, echo, and reason about the mapped cycle, never the odd year. */
    const { cycle: mappedCycle, notice: cycleNotice } = toEvenCycle(input.cycle);

    /* ---------------------------------------------------------------- */
    /*  Itemized expenditures (keyset/SEEK)                             */
    /* ---------------------------------------------------------------- */
    if (mode === 'itemized') {
      const inapplicableInputs = BY_CANDIDATE_ONLY_INPUTS.filter((key) => input[key] !== undefined);
      if (inapplicableInputs.length > 0) {
        throw ctx.fail(
          'inputs_not_applicable_to_mode',
          `Mode "itemized" cannot apply ${inapplicableInputs.join(', ')} — /schedules/schedule_e/ paginates by cursor and has no election_full parameter.`,
          {
            mode,
            inapplicable_inputs: inapplicableInputs,
            supported_inputs: [...ITEMIZED_INPUTS],
          },
        );
      }

      /** Itemized only: by_candidate rejects a party as inapplicable before its width matters. */
      if (input.candidate_party) {
        validatePartyCode('candidate_party', input.candidate_party, { exclusion: true });
      }
      validateScheduleRanges(input);

      /**
       * Schedule E is large enough that an unscoped scan times out upstream, and
       * the timeout is retried — so scope the query the way itemized
       * contributions already do rather than sending an unbounded request.
       */
      const cycle = mappedCycle ?? currentCycle();
      const mostRecent = input.most_recent ?? MOST_RECENT_DEFAULT;
      /**
       * Both `cycle` and `most_recent` can default, and a default the caller
       * cannot see is the failure the criteria echo exists to close — so the
       * echo and the cursor identity are both built from the effective values,
       * not the raw input. Binding the cursor to the effective values also
       * keeps an omitted `most_recent` and an explicit `true` on one identity,
       * and an odd cycle and the even cycle it maps to.
       */
      const applied = { ...input, cycle, most_recent: mostRecent };
      const params: FecParams = {
        per_page: input.per_page,
        most_recent: mostRecent,
        cycle,
      };

      if (input.committee_id) params.committee_id = input.committee_id;
      if (input.candidate_id) params.candidate_id = input.candidate_id;
      if (input.support_oppose) params.support_oppose_indicator = input.support_oppose;
      if (input.payee_name) params.payee_name = input.payee_name;
      if (input.candidate_office) params.candidate_office = input.candidate_office;
      if (input.candidate_office_state)
        params.candidate_office_state = input.candidate_office_state;
      if (input.candidate_office_district)
        params.candidate_office_district = input.candidate_office_district;
      if (input.candidate_party) params.candidate_party = input.candidate_party;
      if (input.min_date) params.min_date = input.min_date;
      if (input.max_date) params.max_date = input.max_date;
      if (input.min_amount !== undefined) params.min_amount = input.min_amount;
      if (input.max_amount !== undefined) params.max_amount = input.max_amount;
      if (input.is_notice !== undefined) params.is_notice = input.is_notice;
      if (input.sort) {
        params.sort = input.sort;
        /**
         * Many Schedule E rows carry a null `office_total_ytd`, and a descending
         * sort orders nulls first — so `-office_total_ytd` would lead with empty
         * rows instead of the highest totals. Ascending already places nulls
         * last, making this a no-op there.
         */
        params.sort_nulls_last = true;
      }

      const query = cursorQuery('openfec_search_expenditures', applied);
      const resume = input.cursor ? decodeCursor(input.cursor, query) : undefined;
      if (resume) Object.assign(params, resume.indexes);

      const result = await fec.searchExpenditures(params, query, ctx, resume?.delivered);
      ctx.log.info('Itemized expenditures fetched', {
        committee_id: input.committee_id,
        candidate_id: input.candidate_id,
        cycle,
        count: result.pagination.count,
        returned: result.results.length,
      });

      /**
       * Schedule E does not require a committee_id, so a candidate- or
       * race-scoped page spans several spending committees: hoist the committee
       * only when the caller pinned one, and otherwise carry each spender once
       * in the page's `committees` map. The embedded `candidate` sub-object
       * carries nothing the row and the echoed cycle do not already state.
       */
      const trimmed = trimScheduleRows(result.results as Record<string, unknown>[], {
        hoistCommittee: Boolean(input.committee_id),
        drop: ['candidate'],
        collect: [COMMITTEES],
      });

      ctx.enrich.total(result.pagination.count);
      /** `notice` is last-wins: the mapped-cycle sentence and the page's own go out in one call. */
      const notice = [
        cycleNotice,
        itemizedPageNotice(
          result.pagination,
          trimmed.results,
          'No independent expenditures matched. Try a different cycle, broaden filters, or verify the candidate_id/committee_id. Not all races attract significant outside spending.',
        ),
      ]
        .filter(Boolean)
        .join(' ');
      if (notice) ctx.enrich.notice(notice);

      return {
        results: trimmed.results,
        ...(trimmed.committee ? { committee: trimmed.committee } : {}),
        ...(trimmed.committees ? { committees: trimmed.committees } : {}),
        mode: 'itemized' as const,
        next_cursor: result.nextCursor,
        count: result.pagination.count,
        ...approximateCount(result.pagination),
        search_criteria: buildSearchCriteria(applied),
      };
    }

    /* ---------------------------------------------------------------- */
    /*  By candidate (page-based)                                       */
    /* ---------------------------------------------------------------- */
    const inapplicable = ITEMIZED_ONLY_INPUTS.filter(
      (key) => input[key] !== undefined && input[key] !== '',
    );
    if (inapplicable.length > 0) {
      throw ctx.fail(
        'itemized_only_filters_in_aggregate_mode',
        `Mode "by_candidate" cannot apply ${inapplicable.join(', ')} — /schedules/schedule_e/by_candidate/ accepts only ${BY_CANDIDATE_INPUTS}. Sending them would have returned an unfiltered per-candidate aggregate.`,
        {
          mode: input.mode,
          inapplicable_inputs: inapplicable,
          supported_inputs: BY_CANDIDATE_INPUTS.split(', '),
        },
      );
    }

    /**
     * A whole race is a valid scope here, but a district race has to be named in
     * full: the endpoint answers 422 for `house` or `senate` without a state, and
     * for `house` without a district. The presidency is a national race — `office`
     * alone is a complete scope, and pairing it with a state matches nothing.
     */
    const raceScoped =
      input.candidate_office === 'P' ||
      (Boolean(input.candidate_office) &&
        Boolean(input.candidate_office_state) &&
        (input.candidate_office !== 'H' || Boolean(input.candidate_office_district)));

    if (!input.candidate_id && !raceScoped) {
      throw ctx.fail('by_candidate_requires_scope', undefined, {
        mode: input.mode,
      });
    }

    /**
     * `election_full` carries no schema default, so the effective value is
     * resolved here and both sent and echoed — upstream would apply the same
     * default silently, reporting a full election period under a criteria echo
     * that named only the two-year cycle.
     */
    const electionFull = input.election_full ?? ELECTION_FULL_DEFAULT;
    /**
     * `/by_candidate/` has no default order, so without a sort its rows come back
     * by committee_id and the largest spenders sit pages deep. No null-ordering
     * flag rides along: `total` is never null there, and the endpoint ignores
     * the null flags anyway.
     */
    const params: FecParams = {
      page: input.page ?? 1,
      per_page: input.per_page,
      election_full: electionFull,
      sort: '-total',
    };

    if (input.committee_id) params.committee_id = input.committee_id;
    if (input.candidate_id) params.candidate_id = input.candidate_id;
    if (input.support_oppose) params.support_oppose = input.support_oppose;
    if (input.candidate_office) params.office = BY_CANDIDATE_OFFICE[input.candidate_office];
    if (input.candidate_office_state) params.state = input.candidate_office_state;
    if (input.candidate_office_district) params.district = input.candidate_office_district;
    if (mappedCycle) params.cycle = mappedCycle;

    const result = await fec.getExpendituresByCandidate(params, ctx);
    ctx.log.info('Expenditures by candidate fetched', {
      count: result.pagination.count,
      returned: result.results.length,
    });

    ctx.enrich.total(result.pagination.count);
    /** `notice` is last-wins: every sentence this page earns goes out in one call. */
    const inCurrentCycle = mappedCycle === undefined || mappedCycle >= currentCycle();
    const notices: string[] = cycleNotice ? [cycleNotice] : [];
    const exhausted = exhaustedPage(result.pagination, result.results.length);
    if (exhausted) {
      notices.push(describeExhaustedPosition(exhausted));
    } else if (result.results.length === 0) {
      notices.push(inCurrentCycle ? BY_CANDIDATE_NONE_REPORTED : BY_CANDIDATE_NO_MATCH);
    }
    const unnamed = electionFull
      ? unnamedSpenderSentence(result.results as Record<string, unknown>[], {
          ...input,
          cycle: mappedCycle,
        })
      : undefined;
    if (unnamed) notices.push(unnamed);
    if (inCurrentCycle) notices.push(noticeGapSentence({ ...input, cycle: mappedCycle }));
    if (notices.length > 0) ctx.enrich.notice(notices.join(' '));

    return {
      results: result.results,
      mode: 'by_candidate' as const,
      pagination: toPagination(result.pagination),
      search_criteria: buildSearchCriteria({
        ...input,
        cycle: mappedCycle,
        election_full: electionFull,
      }),
    };
  },

  format: (result) => {
    if (result.results.length === 0) {
      const exhausted = exhaustedSchedule(result);
      if (exhausted) {
        return formatExhaustedResult(result.search_criteria, exhausted, result.mode);
      }
      return formatEmptyResult(
        result.search_criteria,
        result.mode === 'by_candidate'
          ? BY_CANDIDATE_EMPTY_HINT
          : 'Try a different cycle, broaden filters, or verify the candidate_id/committee_id. Not all races attract significant outside spending.',
        result.mode,
      );
    }

    const isItemized = 'next_cursor' in result && result.next_cursor !== undefined;
    const lines: string[] = [
      `**Mode:** ${result.mode}`,
      ...formatHoistedCommittee(result.committee),
    ];

    if (isItemized) {
      if (result.count != null) {
        lines.push(
          `**${fmtTotal(result.count, result.count_is_approximate, 'total independent expenditures')}**\n`,
        );
      }
    }
    const renderers = committeeRenderers(result);
    for (const r of result.results) {
      lines.push(`${expenditureHeader(r)}\n${renderRecord(r, ROW_HEADER_KEYS, renderers)}`);
    }
    lines.push(...formatCommitteeMaps(result));
    if (isItemized && result.next_cursor) {
      lines.push('\n_More results available._', `next_cursor: \`${result.next_cursor}\``);
    }

    if (result.pagination) {
      const p = result.pagination;
      lines.push(
        `\n_Page ${p.page} of ${p.pages} · ${fmtTotal(p.count, p.count_is_approximate)} · ${p.per_page} per page_`,
      );
    }

    const criteria = formatSearchCriteria(result.search_criteria);
    if (criteria) lines.push(criteria);

    return [{ type: 'text', text: lines.join('\n\n') }];
  },
});
