/**
 * @fileoverview Search itemized committee spending (Schedule B) or get aggregate
 * breakdowns by purpose or recipient. Answers "what is this committee spending money on?"
 * @module mcp-server/tools/definitions/search-disbursements.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import {
  cursorQuery,
  decodeCursor,
  getOpenFecService,
} from '@/services/openfec/openfec-service.js';
import type { FecParams } from '@/services/openfec/types.js';
import { validateStateCode } from './utils/code-validators.js';
import { currentCycle, toEvenCycle } from './utils/election-cycle.js';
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
import { validateCommitteeId } from './utils/id-validators.js';
import { validateScheduleRanges } from './utils/range-validators.js';
import { markRowKinds } from './utils/row-kinds.js';
import {
  CommitteeMapSchema,
  committeeRenderers,
  formatCommitteeMaps,
  formatHoistedCommittee,
  HoistedCommitteeSchema,
  RECIPIENT_COMMITTEES,
  trimScheduleRows,
} from './utils/trim-schedule-row.js';

const modes = ['itemized', 'by_purpose', 'by_recipient', 'by_recipient_id'] as const;

/**
 * Inputs the itemized Schedule B endpoint accepts and the aggregate endpoints
 * do not. Sending one in an aggregate mode used to drop it silently, returning
 * an unnarrowed result set that looks like an answer to the narrowed question.
 */
const ITEMIZED_ONLY_INPUTS = [
  'recipient_name',
  'recipient_state',
  'recipient_city',
  'recipient_committee_id',
  'disbursement_description',
  'disbursement_purpose_category',
  'min_date',
  'max_date',
  'min_amount',
  'max_amount',
  'sort',
  'cursor',
] as const;

/** What the Schedule B aggregate endpoints do accept — quoted in the rejection. */
const AGGREGATE_INPUTS = 'committee_id, cycle, mode, page, per_page';
const ITEMIZED_INPUTS = [
  'mode',
  'committee_id',
  'recipient_name',
  'recipient_state',
  'recipient_city',
  'recipient_committee_id',
  'disbursement_description',
  'disbursement_purpose_category',
  'cycle',
  'min_date',
  'max_date',
  'min_amount',
  'max_amount',
  'sort',
  'per_page',
  'cursor',
] as const;

export const searchDisbursements = tool('openfec_search_disbursements', {
  description:
    'Search itemized committee spending (Schedule B) or get aggregate breakdowns by purpose or recipient. All modes require a committee_id. Use to answer "what is this committee spending money on?" or "who is receiving payments from this committee?"',
  annotations: { readOnlyHint: true, idempotentHint: true },

  errors: [
    {
      reason: 'itemized_only_filters_in_aggregate_mode',
      code: JsonRpcErrorCode.ValidationError,
      when: 'An itemized-only filter was supplied alongside an aggregate mode, which cannot apply it',
      recovery: `Re-run with mode "itemized" to filter by recipient, description, date range, or amount, or drop the named inputs to keep the aggregate. Aggregate modes accept only ${AGGREGATE_INPUTS}.`,
    },
    {
      reason: 'inputs_not_applicable_to_mode',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Itemized mode receives an explicit page number that its keyset endpoint cannot apply',
      recovery: 'Remove page and use per_page plus cursor to navigate itemized results.',
    },
  ],

  input: z.object({
    mode: z
      .enum(modes)
      .default('itemized')
      .describe(
        'Query mode. "itemized" returns individual disbursement records (keyset pagination). "by_purpose" aggregates by purpose category. "by_recipient" aggregates by recipient name. "by_recipient_id" aggregates by recipient committee ID (committee-to-committee transfers).',
      ),
    committee_id: z
      .string()
      .min(1)
      .describe(
        'Spending committee ID (e.g., C00703975). Get IDs from openfec_search_committees results. Required for all modes.',
      ),
    recipient_name: z.string().optional().describe('Full-text payee name search. Itemized only.'),
    recipient_state: z.string().optional().describe('Recipient state. Itemized only.'),
    recipient_city: z.string().optional().describe('Recipient city. Itemized only.'),
    recipient_committee_id: z
      .string()
      .optional()
      .describe('Recipient committee ID (for committee-to-committee transfers). Itemized only.'),
    disbursement_description: z
      .string()
      .optional()
      .describe('Full-text description search (e.g., "media buy", "consulting"). Itemized only.'),
    disbursement_purpose_category: z
      .string()
      .optional()
      .describe(
        "Purpose category, case-insensitive: ADMINISTRATIVE, ADVERTISING, CONTRIBUTIONS, EVENTS, FUNDRAISING, LOAN-REPAYMENTS, MATERIALS, OTHER, POLLING, REFUNDS, TRANSFERS, or TRAVEL. A by_purpose row's `purpose` passes straight in. Itemized only.",
      ),
    cycle: z
      .number()
      .optional()
      .describe(
        'Two-year election cycle (e.g., 2024); an odd year maps to the even cycle that contains it. Itemized mode defaults to the current cycle when omitted — Schedule B spans all history, and an all-history scan of an active committee times out upstream. Pass an explicit cycle to search an earlier period.',
      ),
    min_date: z
      .string()
      .optional()
      .describe('Earliest disbursement date (YYYY-MM-DD). Itemized only.'),
    max_date: z
      .string()
      .optional()
      .describe('Latest disbursement date (YYYY-MM-DD). Itemized only.'),
    min_amount: z.number().optional().describe('Minimum amount in dollars. Itemized only.'),
    max_amount: z.number().optional().describe('Maximum amount in dollars. Itemized only.'),
    sort: z
      .enum([
        'disbursement_date',
        '-disbursement_date',
        'disbursement_amount',
        '-disbursement_amount',
      ])
      .optional()
      .describe(
        'Sort field. A "-" prefix sorts descending: use "-disbursement_amount" for the biggest payments first, since the ascending form leads with the most negative rows (refunds and voided payments). Itemized only; OpenFEC sorts by "-disbursement_date" when omitted.',
      ),
    page: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        'Page number (1-indexed) for aggregate modes. Explicit page is rejected in itemized mode, which paginates with cursor. Defaults to 1 for aggregates.',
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
            'Itemized disbursement record (mode=itemized) or aggregate row (mode=by_purpose, by_recipient, by_recipient_id). On an itemized row, link_id is a string: the sub_id of the filing that reported the row, as openfec_search_filings returns it. An itemized row with memo_code "X" (memoed_subtotal: true) is a memo entry: it itemizes another row, named by back_reference_transaction_id when filed, or restates earlier activity, and FEC leaves it out of report totals — never add it to the other rows. A row paying a registered committee names it by recipient_committee_id; its record is in recipient_committees. Aggregate rows carry memo_count and memo_total beside count and total: the bucket\'s memo entries, which count and total already exclude — never add memo_total to total.',
          ),
      )
      .describe(
        'Disbursement result set; itemized records or aggregate buckets depending on mode.',
      ),
    mode: z
      .enum(modes)
      .describe(
        'Query mode as the server resolved it. Row shapes differ by mode — itemized rows are individual payments, aggregate rows are buckets with a total — so read this rather than inferring the shape from the fields present.',
      ),
    committee: HoistedCommitteeSchema,
    recipient_committees: CommitteeMapSchema.describe(
      "Committee records for the itemized rows that pay a registered committee (committee-to-committee transfers), keyed by the recipient_committee_id each such row carries: every distinct recipient once, in full, instead of a copy on each row. A row whose record differs from its ID's entry keeps its own. Absent when no row on the page pays a committee.",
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
        'Total matching disbursements (itemized mode). Check count_is_approximate before quoting it as a figure.',
      ),
    count_is_approximate: z
      .boolean()
      .optional()
      .describe(
        'True when OpenFEC reports count as an estimate rather than a tally, which it does on its highest-volume queries. Absent means the count is a tally.',
      ),
    pagination: PaginationSchema.optional().describe(
      'Page-based pagination info (aggregate modes only).',
    ),
    search_criteria: SearchCriteriaSchema,
  }),

  enrichment: {
    totalCount: z.number().describe('Total matching disbursements or aggregate rows.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance when the response needs context: which even cycle an odd cycle input mapped to, how to broaden a search that matched nothing, which requested position ran out when disbursements did match, that the total is an estimate, or how many rows on the page are memo entries not to be added to the rest. Every applicable sentence is joined into this one notice.',
      ),
  },

  async handler(input, ctx) {
    const fec = getOpenFecService();
    const mode = input.mode;
    /** Upstream answers an odd cycle with a 422 or no rows, so every read uses the even cycle containing it. */
    const { cycle: requestedCycle, notice: cycleNotice } = toEvenCycle(input.cycle);

    validateCommitteeId(input.committee_id);

    /* ---------------------------------------------------------------- */
    /*  Itemized disbursements (keyset/SEEK)                            */
    /* ---------------------------------------------------------------- */
    if (mode === 'itemized') {
      if (input.page !== undefined) {
        throw ctx.fail('inputs_not_applicable_to_mode', 'Mode "itemized" cannot apply page.', {
          mode,
          inapplicable_inputs: ['page'],
          supported_inputs: [...ITEMIZED_INPUTS],
        });
      }

      validateScheduleRanges(input);
      /** `/schedules/schedule_b/` reads a leading `-` as exclude, and `other` as foreign, invalid, or missing states. */
      if (input.recipient_state) {
        validateStateCode('recipient_state', input.recipient_state, {
          exclusion: true,
          other: true,
        });
      }

      const cycle = requestedCycle ?? currentCycle();
      /**
       * The cycle can default or map, and a value the caller cannot see is the
       * failure the criteria echo exists to close — so the echo and the cursor
       * identity are both built from the effective values, not the raw input.
       */
      const applied = { ...input, cycle };
      const params: FecParams = {
        committee_id: input.committee_id,
        two_year_transaction_period: cycle,
        per_page: input.per_page,
      };

      if (input.recipient_name) params.recipient_name = input.recipient_name;
      if (input.recipient_state) params.recipient_state = input.recipient_state;
      if (input.recipient_city) params.recipient_city = input.recipient_city;
      if (input.recipient_committee_id)
        params.recipient_committee_id = input.recipient_committee_id;
      if (input.disbursement_description)
        params.disbursement_description = input.disbursement_description;
      if (input.disbursement_purpose_category) {
        params.disbursement_purpose_category = input.disbursement_purpose_category;
      }
      if (input.min_date) params.min_date = input.min_date;
      if (input.max_date) params.max_date = input.max_date;
      if (input.min_amount !== undefined) params.min_amount = input.min_amount;
      if (input.max_amount !== undefined) params.max_amount = input.max_amount;
      if (input.sort) params.sort = input.sort;

      const query = cursorQuery('openfec_search_disbursements', applied);
      const resume = input.cursor ? decodeCursor(input.cursor, query) : undefined;
      if (resume) Object.assign(params, resume.indexes);

      const result = await fec.searchDisbursements(params, query, ctx, resume?.delivered);
      ctx.log.info('Itemized disbursements fetched', {
        committee_id: input.committee_id,
        cycle,
        count: result.pagination.count,
        returned: result.results.length,
      });

      /**
       * committee_id is required here, so every row carries the same committee.
       * A transfer row also carries its recipient's committee record, which
       * moves into the page's recipient_committees map.
       */
      const trimmed = trimScheduleRows(result.results as Record<string, unknown>[], {
        hoistCommittee: true,
        collect: [RECIPIENT_COMMITTEES],
      });

      ctx.enrich.total(result.pagination.count);
      const notice = [
        cycleNotice,
        itemizedPageNotice(
          result.pagination,
          trimmed.results,
          'No itemized disbursements matched. Try a different cycle, broaden name/description filters, or look up the committee by name with openfec_search_committees.',
        ),
      ]
        .filter(Boolean)
        .join(' ');
      if (notice) ctx.enrich.notice(notice);

      return {
        results: trimmed.results,
        ...(trimmed.committee ? { committee: trimmed.committee } : {}),
        ...(trimmed.recipient_committees
          ? { recipient_committees: trimmed.recipient_committees }
          : {}),
        mode: 'itemized' as const,
        next_cursor: result.nextCursor,
        count: result.pagination.count,
        ...approximateCount(result.pagination),
        search_criteria: buildSearchCriteria(applied),
      };
    }

    /* ---------------------------------------------------------------- */
    /*  Aggregate modes                                                 */
    /* ---------------------------------------------------------------- */
    const inapplicable = ITEMIZED_ONLY_INPUTS.filter(
      (key) => input[key] !== undefined && input[key] !== '',
    );
    if (inapplicable.length > 0) {
      throw ctx.fail(
        'itemized_only_filters_in_aggregate_mode',
        `Mode "${mode}" cannot apply ${inapplicable.join(', ')} — the Schedule B aggregate endpoints accept only ${AGGREGATE_INPUTS}. Sending them would have returned an unfiltered aggregate.`,
        {
          mode,
          inapplicable_inputs: inapplicable,
          supported_inputs: AGGREGATE_INPUTS.split(', '),
        },
      );
    }

    const params: FecParams = {
      committee_id: input.committee_id,
      page: input.page ?? 1,
      per_page: input.per_page,
      sort: '-total',
      sort_hide_null: true,
    };
    if (requestedCycle) params.cycle = requestedCycle;

    const result = await fec.getDisbursementAggregates(mode, params, ctx);
    ctx.log.info('Disbursement aggregates fetched', {
      mode,
      committee_id: input.committee_id,
      cycle: requestedCycle,
      count: result.pagination.count,
      returned: result.results.length,
    });

    ctx.enrich.total(result.pagination.count);
    /** `notice` is last-wins, so every sentence this page earns goes out in one call. */
    const notices = cycleNotice ? [cycleNotice] : [];
    const exhausted = exhaustedPage(result.pagination, result.results.length);
    if (exhausted) {
      notices.push(describeExhaustedPosition(exhausted));
    } else if (result.results.length === 0) {
      notices.push(
        'No disbursement aggregates matched. Verify the committee_id is correct and the cycle is set correctly.',
      );
    }
    if (notices.length > 0) ctx.enrich.notice(notices.join(' '));

    return {
      results: result.results,
      mode,
      pagination: toPagination(result.pagination),
      search_criteria: buildSearchCriteria({ ...input, cycle: requestedCycle }),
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
        'Try a different cycle, broaden name/description filters, or look up the committee by name with openfec_search_committees.',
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
          `**${fmtTotal(result.count, result.count_is_approximate, 'total disbursements')}**\n`,
        );
      }
      const renderers = committeeRenderers(result);
      for (const r of result.results) {
        const name = headerText(String(r.recipient_name ?? 'Unknown'));
        const header = markRowKinds(`**${name}**`, r);
        lines.push(`${header}\n${renderRecord(r, new Set(['recipient_name']), renderers)}`);
      }
      lines.push(...formatCommitteeMaps(result));
      if (result.next_cursor) {
        lines.push('\n_More results available._', `next_cursor: \`${result.next_cursor}\``);
      }
    } else {
      for (const r of result.results) {
        lines.push(renderRecord(r));
      }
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
