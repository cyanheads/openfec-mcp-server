/**
 * @fileoverview Tool for searching FEC filings and reports. Covers all
 * disclosure documents: financial reports (F3/F3P/F3X), statements of
 * candidacy, organizational filings, 24/48-hour notices, and amendments.
 * Defaults to `is_amended=false` for F5/F6 and OpenFEC's `most_recent=true`
 * otherwise, which can still return superseded rows (`is_amended: true`,
 * headed `· superseded`) that stay out of sums.
 * @module mcp-server/tools/definitions/search-filings.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getOpenFecService } from '@/services/openfec/openfec-service.js';
import type { FecParams } from '@/services/openfec/types.js';
import { toEvenCycle } from './utils/election-cycle.js';
import {
  APPROXIMATE_COUNT_NOTICE,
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
import { validateCandidateId, validateCommitteeId } from './utils/id-validators.js';
import { validateRange } from './utils/range-validators.js';
import { dropEmptyFields } from './utils/trim-schedule-row.js';

/** Fields a filing's record header shows, left out of its field lines. */
const HEADER_KEYS: ReadonlySet<string> = new Set(['form_type', 'committee_name', 'committee_id']);

/**
 * A filing's record header, `**FORM** — NAME (ID)`, every upstream value
 * encoded for one line. A version a later amendment replaced (`is_amended:
 * true`) ends `· superseded`, or `· superseded by N` when
 * `most_recent_file_number` names another filing; OpenFEC records the
 * filing's own number there on some superseded versions.
 */
function filingHeader(filing: Record<string, unknown>): string {
  const formType = headerText(str(filing, 'form_type'));
  const committeeName = headerText(str(filing, 'committee_name'));
  const committeeId = headerText(str(filing, 'committee_id'));
  const header = `**${formType}** — ${committeeName} (${committeeId})`;
  if (filing.is_amended !== true) return header;
  const replacement = filing.most_recent_file_number;
  const named =
    (typeof replacement === 'number' || typeof replacement === 'string') &&
    String(replacement) !== String(filing.file_number);
  return named
    ? `${header} · superseded by ${headerText(String(replacement))}`
    : `${header} · superseded`;
}

/**
 * One form code, or one left out with OpenFEC's leading `-` (`-F3X`), in any
 * case. OpenFEC reads `form_type` as a single literal code: a list (`F3X,F6`,
 * `F3X F6`) or any other punctuation answers 200 with no rows, and a bare or
 * doubled `-` answers with every filing.
 */
const FORM_TYPE_CODE = /^-?[A-Za-z0-9]+$/;

/**
 * Forms OpenFEC versions through `is_amended` alone: it leaves `most_recent`
 * null on every F6 48-hour notice and on most F5 24/48-hour reports, and either
 * value of that filter drops a null row.
 */
const IS_AMENDED_FORMS: ReadonlySet<string> = new Set(['F5', 'F6']);

/**
 * The version filter sent to `/filings/`: the caller's flags when either is
 * given, otherwise `is_amended=false` for F5 and F6 and `most_recent=true` for
 * any other form or none. The other forms keep `most_recent` because OpenFEC
 * leaves `is_amended` null on some current filings that `most_recent` counts
 * as newest; a search without `form_type` keeps it so its answers don't move.
 */
function versionFilter(
  formType: string | undefined,
  isAmended: boolean | undefined,
  mostRecent: boolean | undefined,
): { is_amended?: boolean; most_recent?: boolean } {
  if (isAmended !== undefined || mostRecent !== undefined) {
    return {
      ...(isAmended !== undefined && { is_amended: isAmended }),
      ...(mostRecent !== undefined && { most_recent: mostRecent }),
    };
  }
  return formType && IS_AMENDED_FORMS.has(formType.toUpperCase())
    ? { is_amended: false }
    : { most_recent: true };
}

/** Guidance emitted when `candidate_id` scopes a search without `committee_id` or explicit `form_type: "F2"`. */
const CANDIDATE_ID_SCOPE_NOTICE =
  "candidate_id matches only filings filed under the candidate's own ID (Form 2 statements and occasional candidate-level F99/FRQ notices), never committee reports. For a candidate's campaign reports, call openfec_search_committees with candidate_id to get the committee_id, then call openfec_search_filings with committee_id alone.";

/** Guidance emitted when both `candidate_id` and `committee_id` are sent and match nothing. */
const CANDIDATE_AND_COMMITTEE_ID_NOTICE =
  "OpenFEC filings never carry both a C… committee_id and a candidate_id — committee reports have candidate_id: null and candidate filings carry the candidate ID as committee_id. Drop candidate_id to search the committee's reports, or drop committee_id for the candidate's own Form 2/F99/FRQ filings.";

/** True when a search uses `candidate_id` without `committee_id` and without asking specifically for Form 2. */
function needsCandidateScopeNotice(criteria: Record<string, unknown>): boolean {
  if (typeof criteria.candidate_id !== 'string' || typeof criteria.committee_id === 'string') {
    return false;
  }
  return typeof criteria.form_type !== 'string' || criteria.form_type.toUpperCase() !== 'F2';
}

/**
 * What to try after a search, as sent (`criteria`), matched nothing.
 * Mutually exclusive IDs (`candidate_id` + `committee_id`) and candidate-only
 * scope (`candidate_id` without explicit Form 2) take precedence over
 * `most_recent` on F5/F6 because changing the version flag cannot match
 * committee filings under a candidate ID.
 */
function emptyHint(criteria: Record<string, unknown>): string {
  if (typeof criteria.candidate_id === 'string' && typeof criteria.committee_id === 'string') {
    return CANDIDATE_AND_COMMITTEE_ID_NOTICE;
  }
  if (needsCandidateScopeNotice(criteria)) {
    return CANDIDATE_ID_SCOPE_NOTICE;
  }
  const formType = criteria.form_type;
  const versionGap =
    criteria.most_recent !== undefined &&
    typeof formType === 'string' &&
    IS_AMENDED_FORMS.has(formType.toUpperCase());
  return versionGap
    ? 'OpenFEC leaves most_recent unset on F6 notices and most F5 24/48-hour reports, so most_recent matches few or none of them: drop it to search current versions by is_amended: false, or pass is_amended: true for superseded ones.'
    : 'Try removing the form_type or report_type filter, broadening the date range, or looking up the committee by name with openfec_search_committees.';
}

export const searchFilings = tool('openfec_search_filings', {
  description:
    'Search FEC filings and reports by committee, form type, or date range. Covers financial reports (F3/F3P/F3X), statements of candidacy (F2), organizational filings (F1), 24-hour IE notices (F24), 48-hour contribution notices (F6), and amendments. candidate_id matches only filings under the candidate\'s own ID (Form 2 statements and occasional candidate-level F99/FRQ notices), never committee reports — for campaign reports, call openfec_search_committees with candidate_id and search here with committee_id alone. Defaults to is_amended: false for F5/F6 and OpenFEC\'s most_recent: true otherwise; most_recent: true can still return superseded rows (is_amended: true, headed "· superseded"), which stay out of sums.',
  annotations: { readOnlyHint: true, idempotentHint: true },

  errors: [
    {
      reason: 'invalid_form_type',
      code: JsonRpcErrorCode.ValidationError,
      when: 'form_type is a list, carries punctuation other than one leading "-", or is a bare "-"',
      recovery:
        'Search one form per call (form_type F3X, then form_type F6) and combine the results.',
    },
  ],

  input: z.object({
    committee_id: z
      .string()
      .optional()
      .describe(
        'Filing committee ID (e.g., C00358796). Get IDs from openfec_search_committees results.',
      ),
    candidate_id: z
      .string()
      .optional()
      .describe(
        "FEC candidate ID (e.g., P00003392) from openfec_search_candidates. Matches only filings filed under the candidate's own ID (Form 2 statements of candidacy and occasional candidate-level F99/FRQ notices), never committee financial reports — committee reports carry candidate_id: null and match nothing with candidate_id or alongside committee_id. For committee reports, look up the committee with openfec_search_committees using candidate_id, then pass committee_id alone.",
      ),
    filer_name: z.string().optional().describe('Full-text filer name search.'),
    form_type: z
      .string()
      .optional()
      .describe(
        'One FEC form type per call, or one to leave out with a leading "-" (-F3X). Common: F3 (House/Senate quarterly), F3P (Presidential), F3X (PAC/party), F24 (24-hour IE notice), F5 (IE by persons), F6 (48-hour contribution notice), F1 (statement of organization), F2 (statement of candidacy). A search without form_type leaves out F6 notices and F5 24/48-hour reports, which OpenFEC files with no most_recent value. With F5 or F6 and neither version flag, current versions are selected by is_amended: false; most_recent: true still reaches the F5 reports OpenFEC leaves without an is_amended value.',
      ),
    report_type: z
      .string()
      .optional()
      .describe(
        'Report type code. Common: Q1/Q2/Q3 (quarterly), YE (year-end), M3-M12 (monthly), 12G/12P/30G (pre/post election).',
      ),
    report_year: z.number().optional().describe('Filing year.'),
    cycle: z
      .number()
      .optional()
      .describe('Two-year election cycle; an odd year maps to the even cycle that contains it.'),
    is_amended: z
      .boolean()
      .optional()
      .describe(
        'Version filter. false: current versions only, each filing never amended or the latest amendment of one. true: superseded versions only, each one a later amendment replaced. Whether a filing is itself an amendment is amendment_indicator on its row (N new, A amendment, T termination), not this flag. Sent alone unless most_recent is also given.',
      ),
    most_recent: z
      .boolean()
      .optional()
      .describe(
        'Version filter following OpenFEC\'s flag. true: filings OpenFEC marks newest — OpenFEC still sets most_recent: true alongside is_amended: true on some superseded rows (headed "· superseded"), which stay out of sums; false: versions OpenFEC does not mark newest, mostly superseded ones. OpenFEC leaves most_recent unset on F6 notices and most F5 24/48-hour reports, so either value leaves those out. With neither is_amended nor most_recent given, the search sends is_amended: false for form_type F5 or F6 and most_recent: true otherwise; search_criteria shows the filter sent.',
      ),
    min_receipt_date: z
      .string()
      .optional()
      .describe('Earliest date FEC received the filing (YYYY-MM-DD).'),
    max_receipt_date: z.string().optional().describe('Latest FEC receipt date (YYYY-MM-DD).'),
    page: z.number().int().min(1).default(1).describe('Page number (1-indexed).'),
    per_page: z.number().int().min(1).max(100).default(20).describe('Results per page.'),
  }),

  output: z.object({
    results: z
      .array(
        z
          .looseObject({})
          .describe(
            'Filing record; common keys include form_type, committee_id, committee_name, report_type, financial totals, pdf_url, sub_id (the filing identifier itemized rows carry as link_id), and the version keys: file_number, is_amended (true: a later amendment superseded this version), most_recent, amendment_indicator (N new, A amendment, T termination), and most_recent_file_number (the newest version in the chain, when OpenFEC records it; some superseded versions carry their own number).',
          ),
      )
      .describe('Filing result set; one record per match.'),
    pagination: PaginationSchema,
    search_criteria: SearchCriteriaSchema,
  }),

  enrichment: {
    totalCount: z.number().describe('Total matching filings before pagination.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance when the response needs context: which even cycle an odd cycle input mapped to, why a candidate_id search omits committee reports (or why candidate_id with committee_id matched nothing), what to change in a search that matched nothing, which requested position ran out when filings did match, or that the total is an estimate.',
      ),
  },

  async handler(input, ctx) {
    if (input.committee_id) validateCommitteeId(input.committee_id);
    if (input.candidate_id) validateCandidateId(input.candidate_id);

    validateRange({
      minField: 'min_receipt_date',
      minValue: input.min_receipt_date,
      maxField: 'max_receipt_date',
      maxValue: input.max_receipt_date,
      valueType: 'date',
    });

    /** Edge whitespace trimmed: OpenFEC matches no filing on ` F6`. */
    const formType = input.form_type?.trim() || undefined;
    if (formType !== undefined && !FORM_TYPE_CODE.test(formType)) {
      throw ctx.fail(
        'invalid_form_type',
        `form_type takes one form per call, such as F3X, or one form to leave out with a leading "-" (-F3X) — got "${input.form_type}". OpenFEC reads form_type as one literal code, so a list or other punctuation selects no filing or every filing, never the forms named.`,
        { field: 'form_type', value: input.form_type },
      );
    }
    const version = versionFilter(formType, input.is_amended, input.most_recent);

    const fec = getOpenFecService();
    /** Upstream answers an odd cycle with no rows, so the search uses the even cycle containing it. */
    const { cycle, notice: cycleNotice } = toEvenCycle(input.cycle);

    const params: FecParams = {
      committee_id: input.committee_id,
      candidate_id: input.candidate_id,
      q_filer: input.filer_name,
      form_type: formType,
      report_type: input.report_type,
      report_year: input.report_year,
      cycle,
      ...version,
      min_receipt_date: input.min_receipt_date,
      max_receipt_date: input.max_receipt_date,
      page: input.page,
      per_page: input.per_page,
    };

    ctx.log.info('Searching filings', {
      committee_id: input.committee_id,
      form_type: formType,
      cycle,
    });

    const result = await fec.searchFilings(params, ctx);
    /** The filters as sent, so a version filter the caller left to the server is visible. */
    const criteria = buildSearchCriteria({ ...input, form_type: formType, cycle, ...version });

    ctx.enrich.total(result.pagination.count);
    /** `notice` is last-wins, so every sentence this page earns goes out in one call. */
    const notices = cycleNotice ? [cycleNotice] : [];
    const exhausted = exhaustedPage(result.pagination, result.results.length);
    if (exhausted) {
      notices.push(describeExhaustedPosition(exhausted));
    } else if (result.results.length === 0) {
      notices.push(`No filings matched. ${emptyHint(criteria)}`);
    } else {
      if (result.pagination.is_count_exact === false) {
        notices.push(APPROXIMATE_COUNT_NOTICE);
      }
      if (needsCandidateScopeNotice(criteria)) {
        notices.push(CANDIDATE_ID_SCOPE_NOTICE);
      }
    }
    if (notices.length > 0) ctx.enrich.notice(notices.join(' '));

    return {
      results: result.results.map(dropEmptyFields),
      pagination: toPagination(result.pagination),
      search_criteria: criteria,
    };
  },

  format(result) {
    if (result.results.length === 0) {
      const exhausted = exhaustedPage(result.pagination, 0);
      if (exhausted) return formatExhaustedResult(result.search_criteria, exhausted);
      return formatEmptyResult(result.search_criteria, emptyHint(result.search_criteria));
    }

    const lines = result.results.map((f) => {
      const header = filingHeader(f);
      const fields = renderRecord(f, HEADER_KEYS);
      return fields ? `${header}\n${fields}` : header;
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
