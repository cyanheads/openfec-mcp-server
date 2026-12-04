/**
 * @fileoverview Tests for the search-candidates tool — single lookup, search,
 * totals merging, validation, and format rendering.
 * @module tests/mcp-server/tools/definitions/search-candidates.tool.test
 */

import type { CallToolResult, ContentBlock } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockService = {
  searchCandidates: vi.fn(),
  getCandidate: vi.fn(),
  getCandidateTotals: vi.fn(),
  getAllCandidateTotals: vi.fn(),
  searchCommittees: vi.fn(),
  getCommittee: vi.fn(),
  searchContributions: vi.fn(),
  getContributionAggregates: vi.fn(),
  searchDisbursements: vi.fn(),
  getDisbursementAggregates: vi.fn(),
  searchExpenditures: vi.fn(),
  getExpendituresByCandidate: vi.fn(),
  searchFilings: vi.fn(),
  searchElections: vi.fn(),
  getElectionSummary: vi.fn(),
  searchLegal: vi.fn(),
  getCalendarDates: vi.fn(),
  getReportingDates: vi.fn(),
  getElectionDates: vi.fn(),
};

vi.mock('@/services/openfec/openfec-service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/openfec/openfec-service.js')>()),
  getOpenFecService: () => mockService,
}));

import { searchCandidates } from '@/mcp-server/tools/definitions/search-candidates.tool.js';
import { contractFailure, declaredRecovery } from './contract-failure.js';
import { asParsed, HOSTILE_HEADER, readBack } from './markdown-readback.js';

const PAGE = { page: 1, pages: 1, count: 0, per_page: 20 };

const candidateRecord = (overrides: Record<string, unknown> = {}) => ({
  candidate_id: 'P00003392',
  name: 'BIDEN, JOSEPH R JR',
  party_full: 'DEMOCRATIC PARTY',
  party: 'DEM',
  state: 'DE',
  office_full: 'President',
  office: 'P',
  incumbent_challenge_full: 'Incumbent',
  incumbent_challenge: 'I',
  district_number: 0,
  ...overrides,
});

const totalsRecord = (overrides: Record<string, unknown> = {}) => ({
  candidate_id: 'P00003392',
  receipts: 250_000_000,
  disbursements: 200_000_000,
  cash_on_hand_end_period: 50_000_000,
  debts_owed_by_committee: 1_000_000,
  coverage_end_date: '2024-06-30',
  ...overrides,
});

/** Narrows the first `format()` block to its text payload. */
const formatText = (blocks: ContentBlock[]): string => {
  const [block] = blocks;
  if (block?.type !== 'text') throw new Error('format() did not return a text block');
  return block.text;
};

/** Every text block of a tool result, joined — the `content[]` surface a client reads. */
const contentText = (result: CallToolResult): string =>
  result.content
    .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
    .map((b) => b.text)
    .join('\n');

/** The deadline the tool hands each service read. */
const BUDGET = { deadlineMs: expect.any(Number) };

const makeCtx = () => createMockContext({ errors: searchCandidates.errors });

describe('searchCandidates', () => {
  let ctx: ReturnType<typeof makeCtx>;

  beforeEach(() => {
    ctx = makeCtx();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('handler', () => {
    it('searches candidates by query', async () => {
      const candidates = [candidateRecord()];
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: candidates,
      });

      const input = searchCandidates.input.parse({ query: 'Biden' });
      const result = await searchCandidates.handler(input, ctx);

      expect(mockService.searchCandidates).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'Biden', page: 1, per_page: 20 }),
        ctx,
        BUDGET,
      );
      expect(result.candidates).toEqual(candidates);
      expect(result.pagination.count).toBe(1);
      expect(getEnrichment(ctx).totalCount).toBe(1);
      expect(getEnrichment(ctx).notice).toBeUndefined();
      // The echo lands on non-empty responses too, so filters can be verified.
      expect(result.search_criteria).toEqual({ query: 'Biden', include_totals: false });
      expect(result.search_criteria).not.toHaveProperty('per_page');
      expect(formatText(searchCandidates.format!(result))).toContain('include_totals=false');
    });

    it('fetches a single candidate by ID', async () => {
      const candidates = [candidateRecord()];
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: candidates,
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [totalsRecord()],
        complete: true,
      });

      const input = searchCandidates.input.parse({ candidate_id: 'P00003392' });
      const result = await searchCandidates.handler(input, ctx);

      expect(mockService.getCandidate).toHaveBeenCalledWith('P00003392', ctx, BUDGET);
      expect(result.candidates).toEqual(candidates);
    });

    it('keeps candidate-ID totals scope in structured and formatted criteria', async () => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidateRecord()],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [totalsRecord({ cycle: 2024 })],
        complete: true,
      });

      const input = searchCandidates.input.parse({
        candidate_id: 'P00003392',
        cycle: 2024,
        election_year: 2024,
        include_totals: true,
      });
      const result = await searchCandidates.handler(input, ctx);

      expect(mockService.getAllCandidateTotals).toHaveBeenCalledWith(
        expect.objectContaining({
          candidate_id: ['P00003392'],
          cycle: 2024,
          election_year: 2024,
        }),
        ctx,
        BUDGET,
      );
      expect(result.search_criteria).toEqual({
        candidate_id: 'P00003392',
        cycle: 2024,
        election_year: 2024,
        include_totals: true,
        election_full: true,
      });
      const text = formatText(searchCandidates.format!(result));
      expect(text).toContain('candidate_id=P00003392');
      expect(text).toContain('cycle=2024');
      expect(text).toContain('election_year=2024');
      expect(text).toContain('include_totals=true');
      expect(text).toContain('election_full=true');
    });

    it('auto-includes totals when fetching by candidate_id', async () => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidateRecord()],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [totalsRecord()],
        complete: true,
      });

      const input = searchCandidates.input.parse({ candidate_id: 'P00003392' });
      const result = await searchCandidates.handler(input, ctx);

      expect(mockService.getAllCandidateTotals).toHaveBeenCalledOnce();
      expect(result.totals).toEqual([totalsRecord()]);
      expect(result.search_criteria).toEqual({
        candidate_id: 'P00003392',
        include_totals: true,
        election_full: true,
      });
      expect(formatText(searchCandidates.format!(result))).toContain('include_totals=true');
    });

    it('throws on invalid candidate_id format with a friendly McpError', async () => {
      // .regex() removed from Zod schema — validation now fires in handler via validateCandidateId
      const input = searchCandidates.input.parse({ candidate_id: 'INVALID' });
      const err = await Promise.resolve(searchCandidates.handler(input, ctx)).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(McpError);
      expect((err as McpError).data).toMatchObject({ reason: 'invalid_candidate_id' });
    });

    it("keys the totals walk to the page's candidates, never the candidate search's paging", async () => {
      const candidates = [
        candidateRecord({ candidate_id: 'S2CA01110', name: 'SMITH, A' }),
        candidateRecord({ candidate_id: 'S8MO00301', name: 'SMITH, B' }),
      ];
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { page: 2, pages: 5, count: 90, per_page: 10 },
        results: candidates,
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [
          totalsRecord({ candidate_id: 'S2CA01110', cycle: 2024 }),
          totalsRecord({ candidate_id: 'S8MO00301', cycle: 2020 }),
        ],
        complete: true,
      });

      const input = searchCandidates.input.parse({
        query: 'smith',
        office: 'S',
        per_page: 10,
        page: 2,
        include_totals: true,
      });
      const result = await searchCandidates.handler(input, ctx);

      expect(mockService.getAllCandidateTotals).toHaveBeenCalledOnce();
      const [params] = mockService.getAllCandidateTotals.mock.calls[0]!;
      expect(params).toMatchObject({ candidate_id: ['S2CA01110', 'S8MO00301'] });
      expect(params).not.toHaveProperty('page');
      expect(params).not.toHaveProperty('per_page');
      expect(result.totals).toHaveLength(2);
      expect(mockService.getCandidateTotals).not.toHaveBeenCalled();
    });

    it('spends one budget across the candidate read and the totals walk', async () => {
      vi.useFakeTimers();
      mockService.searchCandidates.mockImplementationOnce(async () => {
        vi.advanceTimersByTime(30_000);
        return {
          pagination: { ...PAGE, count: 1 },
          results: [candidateRecord({ candidate_id: 'S2CA01110' })],
        };
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({ results: [], complete: true });

      const input = searchCandidates.input.parse({ query: 'smith', include_totals: true });
      await searchCandidates.handler(input, ctx);

      expect(mockService.searchCandidates.mock.calls[0]![2]).toEqual({ deadlineMs: 50_000 });
      expect(mockService.getAllCandidateTotals.mock.calls[0]![2]).toEqual({ deadlineMs: 20_000 });
    });

    it('skips totals when include_totals=false', async () => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidateRecord()],
      });

      const input = searchCandidates.input.parse({
        candidate_id: 'P00003392',
        include_totals: false,
      });
      const result = await searchCandidates.handler(input, ctx);

      expect(mockService.getAllCandidateTotals).not.toHaveBeenCalled();
      expect(result.totals).toBeUndefined();
    });

    it.each([
      [{ cycle: 2024 }, ['cycle']],
      [{ election_year: 2024 }, ['election_year']],
      [{ cycle: 2024, election_year: 2024 }, ['cycle', 'election_year']],
    ] as const)(
      'rejects totals-only scope %o when totals are disabled',
      async (totalsScope, inapplicableInputs) => {
        const err = await contractFailure(searchCandidates, {
          candidate_id: 'P00003392',
          include_totals: false,
          ...totalsScope,
        });

        expect(err.data).toMatchObject({
          reason: 'inputs_not_applicable_to_id_lookup',
          inapplicable_inputs: inapplicableInputs,
          supported_inputs: ['candidate_id', 'include_totals'],
        });
        expect(err.data.recovery?.hint).toContain('include_totals');
        expect(mockService.getCandidate).not.toHaveBeenCalled();
        expect(mockService.getAllCandidateTotals).not.toHaveBeenCalled();
      },
    );

    it('rejects every explicit search-only input on the direct-ID path', async () => {
      const err = await contractFailure(searchCandidates, {
        candidate_id: 'P00003392',
        query: 'Biden',
        state: 'ZZ',
        district: '99',
        office: 'P',
        party: 'DEM',
        incumbent_challenge: 'I',
        candidate_status: 'C',
        has_raised_funds: true,
        page: 2,
        per_page: 50,
      });

      expect(err.data).toMatchObject({
        reason: 'inputs_not_applicable_to_id_lookup',
        inapplicable_inputs: [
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
        ],
        supported_inputs: [
          'candidate_id',
          'include_totals',
          'cycle',
          'election_year',
          'election_full',
        ],
      });
      expect(err.data.recovery?.hint).toBe(
        declaredRecovery(searchCandidates, 'inputs_not_applicable_to_id_lookup'),
      );
      expect(mockService.getCandidate).not.toHaveBeenCalled();
      expect(mockService.getAllCandidateTotals).not.toHaveBeenCalled();
      expect(mockService.searchCandidates).not.toHaveBeenCalled();
    });

    it('reports an inapplicable state on the direct-ID path before checking its width', async () => {
      const err = await contractFailure(searchCandidates, {
        candidate_id: 'P00003392',
        state: 'Georgia',
      });

      expect(err.data).toMatchObject({
        reason: 'inputs_not_applicable_to_id_lookup',
        inapplicable_inputs: ['state'],
      });
      expect(mockService.getCandidate).not.toHaveBeenCalled();
    });

    /**
     * The incomplete-totals notice advises a single candidate_id; a caller who
     * keeps the search's own arguments beside it reads which to drop from the
     * message, since content[] carries no data object.
     */
    it('names the refused inputs in the message on both surfaces', async () => {
      const result = await runToolContract(searchCandidates, {
        office: 'H',
        incumbent_challenge: 'I',
        per_page: 100,
        include_totals: true,
        candidate_id: 'H0AL02087',
      });

      expect(result.isError).toBe(true);
      const { error } = result.structuredContent as { error: { message: string } };
      const message =
        'A direct candidate_id lookup cannot apply office, incumbent_challenge, per_page.';
      expect(error.message).toBe(message);
      expect(contentText(result)).toContain(message);
      expect(mockService.getCandidate).not.toHaveBeenCalled();
    });

    it('sets enrichment notice when search returns empty results', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 0 },
        results: [],
      });

      const input = searchCandidates.input.parse({ query: 'Nonexistent Candidate' });
      await searchCandidates.handler(input, ctx);

      expect(getEnrichment(ctx).totalCount).toBe(0);
      expect(getEnrichment(ctx).notice).toBeDefined();
      expect(getEnrichment(ctx).notice).toContain('No candidates matched');
    });
  });

  describe('format', () => {
    it('renders the criteria echo on a non-empty response', () => {
      const blocks = searchCandidates.format!({
        candidates: [candidateRecord()],
        pagination: { ...PAGE, count: 1 },
        search_criteria: { query: 'Biden', office: 'P' },
      });

      expect(formatText(blocks)).toContain('_Search criteria: query=Biden · office=P_');
    });

    it('renders candidate lines with pagination', () => {
      const blocks = searchCandidates.format!({
        candidates: [candidateRecord()],
        pagination: { ...PAGE, count: 1 },
        search_criteria: {},
      });

      const text = formatText(blocks);
      expect(text).toContain('**BIDEN, JOSEPH R JR** (P00003392)');
      expect(text).toContain('DEMOCRATIC PARTY');
      expect(text).toContain('President');
      expect(text).toContain('DE');
      expect(text).toContain('Page 1 of 1');
      expect(text).toContain('1 total');
      expect(text).toContain('per page');
    });

    it('renders "No candidates found" for empty results', () => {
      const blocks = searchCandidates.format!({
        candidates: [],
        pagination: PAGE,
        search_criteria: { query: 'NOSUCHCANDIDATE' },
      });

      expect(formatText(blocks)).toContain('No results found');
    });

    it('merges financial totals into candidate lines', () => {
      const blocks = searchCandidates.format!({
        candidates: [candidateRecord()],
        totals: [totalsRecord()],
        pagination: { ...PAGE, count: 1 },
        search_criteria: { candidate_id: 'P00003392' },
      });

      const text = formatText(blocks);
      expect(text).toContain('receipts:');
      expect(text).toContain('disbursements:');
      expect(text).toContain('cash_on_hand_end_period:');
      expect(text).toContain('debts_owed_by_committee:');
      expect(text).toContain('coverage_end_date: 2024-06-30');
    });

    it('renders every totals row for a candidate, each headed by the period it covers', () => {
      const blocks = searchCandidates.format!({
        candidates: [candidateRecord()],
        totals: [
          totalsRecord({
            is_election: true,
            election_year: 2016,
            cycle: 2016,
            coverage_start_date: '2013-01-01',
            coverage_end_date: '2016-12-31',
            receipts: 1_000_000,
          }),
          totalsRecord({
            is_election: false,
            election_year: 2016,
            cycle: 2014,
            coverage_start_date: '2013-01-01',
            coverage_end_date: '2014-12-31',
            receipts: 2_000_000,
          }),
          totalsRecord({ cycle: 2008, coverage_end_date: undefined }),
        ],
        pagination: { ...PAGE, count: 1 },
        search_criteria: { candidate_id: 'P00003392' },
      });

      const text = formatText(blocks);
      expect(text).toContain('— Financial Totals (full election 2016: 2013-01-01 – 2016-12-31) —');
      expect(text).toContain('— Financial Totals (two-year cycle 2014: 2013-01-01 – 2014-12-31) —');
      expect(text).toContain(
        '— Financial Totals (cycle 2008, period unknown: unknown – unknown) —',
      );
      expect(text).toContain('receipts: 1000000');
      expect(text).toContain('receipts: 2000000');
    });

    it('reads every upstream value in the candidate and totals headers back exactly', () => {
      const blocks = searchCandidates.format!({
        candidates: [{ candidate_id: HOSTILE_HEADER, name: HOSTILE_HEADER, state: 'DE' }],
        totals: [
          {
            candidate_id: HOSTILE_HEADER,
            is_election: true,
            election_year: HOSTILE_HEADER,
            coverage_start_date: HOSTILE_HEADER,
            coverage_end_date: HOSTILE_HEADER,
          },
          { candidate_id: HOSTILE_HEADER, is_election: false, cycle: HOSTILE_HEADER, receipts: 5 },
        ],
        pagination: { ...PAGE, count: 1 },
        search_criteria: {},
      });

      const parsed = readBack(formatText(blocks));
      const value = asParsed(HOSTILE_HEADER);
      expect(parsed.blocks[0]?.lines).toEqual([
        `${value} (${value})`,
        'state: DE',
        `— Financial Totals (full election ${value}: ${value} – ${value}) —`,
        'is_election: true',
        `election_year: ${value}`,
        `coverage_start_date: ${value}`,
        `coverage_end_date: ${value}`,
        `— Financial Totals (two-year cycle ${value}: unknown – unknown) —`,
        'is_election: false',
        `cycle: ${value}`,
        'receipts: 5',
      ]);
      expect(parsed.html).toEqual([]);
      expect(parsed.links).toEqual([]);
    });
  });

  describe('totals walk', () => {
    const smiths = () => ({
      pagination: { ...PAGE, count: 2 },
      results: [
        candidateRecord({ candidate_id: 'S2CA01110', name: 'SMITH, A' }),
        candidateRecord({ candidate_id: 'S8MO00301', name: 'SMITH, B' }),
      ],
    });

    it('advertises no missing_totals field', () => {
      expect(searchCandidates.output.shape).not.toHaveProperty('missing_totals');
    });

    it('renders every totals row the walk read, with no notice, when it read every page', async () => {
      mockService.searchCandidates.mockResolvedValueOnce(smiths());
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [
          totalsRecord({
            candidate_id: 'S2CA01110',
            is_election: true,
            election_year: 2024,
            cycle: 2024,
            coverage_start_date: '2019-01-01',
            receipts: 2_024,
          }),
          totalsRecord({
            candidate_id: 'S8MO00301',
            is_election: true,
            election_year: 1998,
            cycle: 1998,
            coverage_start_date: '1993-01-01',
            coverage_end_date: '1998-12-31',
            receipts: 1_998,
          }),
        ],
        complete: true,
      });

      const result = await runToolContract(searchCandidates, {
        query: 'smith',
        include_totals: true,
      });

      expect(result.isError).toBeFalsy();
      const structured = result.structuredContent as Record<string, unknown>;
      expect(structured.totals).toEqual([
        expect.objectContaining({ candidate_id: 'S2CA01110', cycle: 2024 }),
        expect.objectContaining({ candidate_id: 'S8MO00301', cycle: 1998 }),
      ]);
      expect(structured).not.toHaveProperty('notice');
      expect(structured).not.toHaveProperty('missing_totals');
      const text = contentText(result);
      expect(text).toContain('— Financial Totals (full election 2024: 2019-01-01 – 2024-06-30) —');
      expect(text).toContain('— Financial Totals (full election 1998: 1993-01-01 – 1998-12-31) —');
      expect(text).toContain('receipts: 1998');
      expect(text).not.toContain('incomplete');
    });

    /** The walk reads candidates whole, so one it never reached shows no totals at all. */
    it('renders the totals read so far with an incomplete notice when the walk ended early', async () => {
      mockService.searchCandidates.mockResolvedValueOnce(smiths());
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [
          totalsRecord({
            candidate_id: 'S2CA01110',
            is_election: true,
            election_year: 2024,
            cycle: 2024,
            coverage_start_date: '2019-01-01',
            receipts: 2_024,
          }),
        ],
        complete: false,
      });

      const result = await runToolContract(searchCandidates, {
        query: 'smith',
        include_totals: true,
      });

      expect(result.isError).toBeFalsy();
      const structured = result.structuredContent as Record<string, unknown>;
      expect(structured.totals).toEqual([
        expect.objectContaining({ candidate_id: 'S2CA01110', cycle: 2024 }),
      ]);
      expect(structured.candidates).toHaveLength(2);
      expect(structured.notice).toContain('Financial totals are incomplete');
      expect(structured.notice).toContain(
        'a candidate shown without financial totals may still have them on file',
      );
      expect(structured.notice).not.toContain('earliest');
      expect(structured.notice).toContain('candidate_id');
      const text = contentText(result);
      expect(text).toContain('— Financial Totals (full election 2024: 2019-01-01 – 2024-06-30) —');
      expect(text).toContain('receipts: 2024');
      expect(text).toContain(structured.notice as string);
    });

    it('discloses a walk that read nothing before its budget ran out', async () => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidateRecord()],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({ results: [], complete: false });

      const result = await runToolContract(searchCandidates, { candidate_id: 'P00003392' });

      expect(result.isError).toBeFalsy();
      const structured = result.structuredContent as Record<string, unknown>;
      expect(structured.totals).toEqual([]);
      expect(structured.notice).toContain('Financial totals are incomplete');
      const text = contentText(result);
      expect(text).toContain('**BIDEN, JOSEPH R JR** (P00003392)');
      expect(text).not.toContain('— Financial Totals');
      expect(text).toContain('Financial totals are incomplete');
    });
  });

  describe('state and party codes', () => {
    it.each([
      [
        'state',
        { state: 'Georgia', office: 'S', cycle: 2026 },
        'invalid_state_code',
        'Georgia',
        'Use the postal code (GA for Georgia, PR for Puerto Rico); OpenFEC files presidential candidates under US and foreign addresses under ZZ.',
      ],
      [
        'party',
        { party: 'Democratic', state: 'GA', office: 'S', cycle: 2026 },
        'invalid_party_code',
        'Democratic',
        'Use the code, not the party name: DEM, REP, LIB, GRE, IND, W (write-in).',
      ],
    ] as const)(
      'rejects a spelled-out %s before any request, on both surfaces',
      async (field, args, reason, value, hint) => {
        const result = await runToolContract(searchCandidates, args);

        expect(result.isError).toBe(true);
        const { error } = result.structuredContent as {
          error: { data: Record<string, unknown> };
        };
        expect(error.data).toMatchObject({ reason, field, value, recovery: { hint } });
        const text = contentText(result);
        expect(text).toContain(`"${value}"`);
        expect(text).toContain(hint);
        expect(text).toContain(reason);
        expect(mockService.searchCandidates).not.toHaveBeenCalled();
        expect(mockService.getAllCandidateTotals).not.toHaveBeenCalled();
      },
    );

    it.each(['GA', 'ga', 'US', 'ZZ', '00', '14', 'D'])('sends state %s as given', async (state) => {
      mockService.searchCandidates.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      await searchCandidates.handler(searchCandidates.input.parse({ state }), ctx);

      expect(mockService.searchCandidates).toHaveBeenCalledWith(
        expect.objectContaining({ state }),
        ctx,
        BUDGET,
      );
    });

    it.each(['DEM', 'dem', 'W', 'D/C', 'N/A'])('sends party %s as given', async (party) => {
      mockService.searchCandidates.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      await searchCandidates.handler(searchCandidates.input.parse({ party }), ctx);

      expect(mockService.searchCandidates).toHaveBeenCalledWith(
        expect.objectContaining({ party }),
        ctx,
        BUDGET,
      );
    });

    /** `/candidates/` filters both through filter_multi, where a leading `-` excludes the code. */
    it('sends an excluded state and party as given', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      await searchCandidates.handler(
        searchCandidates.input.parse({ state: '-GA', party: '-DEM' }),
        ctx,
      );

      expect(mockService.searchCandidates).toHaveBeenCalledWith(
        expect.objectContaining({ state: '-GA', party: '-DEM' }),
        ctx,
        BUDGET,
      );
    });

    /** `/candidates/` has no `other` state: only the STATE_OTHER endpoints do. */
    it.each([
      ['state', { state: 'other' }, 'invalid_state_code', 'other'],
      ['state', { state: '-GAA' }, 'invalid_state_code', '-GAA'],
      ['party', { party: '-DEMO' }, 'invalid_party_code', '-DEMO'],
    ] as const)('rejects %s %j before any request', async (field, args, reason, value) => {
      const err = await contractFailure(searchCandidates, args);

      expect(err.data).toMatchObject({ reason, field, value });
      expect(mockService.searchCandidates).not.toHaveBeenCalled();
    });

    it('skips both checks for the empty strings a form client sends', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      const input = searchCandidates.input.parse({ query: 'smith', state: '', party: '' });
      await searchCandidates.handler(input, ctx);

      expect(mockService.searchCandidates).toHaveBeenCalledOnce();
    });
  });

  describe('exhausted position', () => {
    it('reports a page past the end as exhausted on both surfaces', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { page: 2, pages: 1, count: 1, per_page: 5 },
        results: [],
      });

      const input = searchCandidates.input.parse({ query: 'BIDEN', page: 2, per_page: 5 });
      const result = await searchCandidates.handler(input, ctx);

      expect(result.pagination).toMatchObject({ page: 2, pages: 1, count: 1 });
      expect(getEnrichment(ctx).totalCount).toBe(1);
      expect(getEnrichment(ctx).notice).toContain('Page 2 is past the last page');
      expect(getEnrichment(ctx).notice).not.toContain('No candidates matched');

      const text = formatText(searchCandidates.format!(result));
      expect(text).toContain('No results at this position.');
      expect(text).toContain('1 total');
      expect(text).toContain('Request page 1 or lower');
      expect(text).not.toContain('No results found');
      expect(text).not.toContain('Try broadening your search');
    });

    it('keeps zero-match guidance when nothing matched at all', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { page: 1, pages: 0, count: 0, per_page: 20 },
        results: [],
      });

      const input = searchCandidates.input.parse({ query: 'NOSUCHCANDIDATE' });
      const result = await searchCandidates.handler(input, ctx);

      expect(getEnrichment(ctx).notice).toContain('No candidates matched');

      const text = formatText(searchCandidates.format!(result));
      expect(text).toContain('No results found.');
      expect(text).not.toContain('No results at this position');
    });
  });

  describe('odd cycle', () => {
    const MAPPING =
      'Cycle 2023 maps to 2024: FEC cycles are named for their even closing year, and 2024 covers January 2023 – December 2024.';

    const call = async (input: Record<string, unknown>) => {
      const result = await runToolContract(searchCandidates, input);
      expect(result.isError).toBeFalsy();
      const structured = result.structuredContent as {
        totals?: Record<string, unknown>[];
        notice?: string;
        search_criteria: Record<string, unknown>;
      };
      return { structured, text: contentText(result) };
    };

    /** OpenFEC answers an odd year with no totals rows, which read as a candidate with none. */
    it('reads the totals of a direct lookup for the even cycle containing an odd year', async () => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidateRecord()],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [totalsRecord({ cycle: 2024 })],
        complete: true,
      });

      const { structured, text } = await call({ candidate_id: 'P00003392', cycle: 2023 });

      expect(mockService.getAllCandidateTotals.mock.calls[0]![0]).toMatchObject({ cycle: 2024 });
      expect(structured.totals).toEqual([expect.objectContaining({ cycle: 2024 })]);
      expect(structured.search_criteria).toEqual({
        candidate_id: 'P00003392',
        include_totals: true,
        cycle: 2024,
        election_full: true,
      });
      expect(structured.notice).toBe(MAPPING);
      expect(text).toContain(MAPPING);
    });

    it('searches the even cycle containing an odd year and leads the notice with the mapping', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      const { structured, text } = await call({ query: 'BIDEN', cycle: 2023 });

      expect(mockService.searchCandidates.mock.calls[0]![0]).toMatchObject({ cycle: 2024 });
      expect(structured.search_criteria).toMatchObject({ cycle: 2024 });
      expect(structured.notice).toBe(
        `${MAPPING} No candidates matched. Try a partial name, remove filters like state or office, or check a different election cycle.`,
      );
      expect(text).toContain(MAPPING);
    });

    it('reads an even cycle as sent, with no notice', async () => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidateRecord()],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [totalsRecord({ cycle: 2024 })],
        complete: true,
      });

      const { structured, text } = await call({ candidate_id: 'P00003392', cycle: 2024 });

      expect(mockService.getAllCandidateTotals.mock.calls[0]![0]).toMatchObject({ cycle: 2024 });
      expect(structured.search_criteria).toMatchObject({ cycle: 2024 });
      expect(structured).not.toHaveProperty('notice');
      expect(text).not.toContain('maps to');
    });
  });

  /**
   * OpenFEC's `election_full=true` default reads a Senate or presidential
   * candidate's whole election period, so the tool names the period it read.
   */
  describe('election_full', () => {
    const ossoff = (overrides: Record<string, unknown> = {}) =>
      candidateRecord({
        candidate_id: 'S8GA00180',
        name: 'OSSOFF, T. JONATHAN',
        office: 'S',
        state: 'GA',
        election_years: [2020, 2026],
        ...overrides,
      });

    /** S8GA00180's 2026 rows as `/candidates/totals/` returns them under each flag value. */
    const FULL_2026 = {
      candidate_id: 'S8GA00180',
      cycle: 2026,
      election_year: 2026,
      is_election: true,
      receipts: 136_610_982.33,
      coverage_start_date: '2021-01-01',
      coverage_end_date: '2026-10-14',
    };
    const TWO_YEAR_2026 = {
      ...FULL_2026,
      is_election: false,
      receipts: 115_904_485.77,
      coverage_start_date: '2025-01-01',
    };

    const lookup = async (
      input: Record<string, unknown>,
      totals: Record<string, unknown>[],
      candidate = ossoff(),
    ) => {
      mockService.getCandidate.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [candidate],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({ results: totals, complete: true });
      const result = await runToolContract(searchCandidates, {
        candidate_id: 'S8GA00180',
        ...input,
      });
      expect(result.isError).toBeFalsy();
      return {
        structured: result.structuredContent as Record<string, unknown> & { notice?: string },
        text: contentText(result),
      };
    };

    it('reads the full election period when election_full is omitted, and says so', async () => {
      const { structured, text } = await lookup({ cycle: 2026 }, [FULL_2026]);

      expect(mockService.getAllCandidateTotals.mock.calls[0]![0]).toMatchObject({
        candidate_id: ['S8GA00180'],
        cycle: 2026,
        election_full: true,
      });
      expect(structured.search_criteria).toEqual({
        candidate_id: 'S8GA00180',
        include_totals: true,
        cycle: 2026,
        election_full: true,
      });
      expect(text).toContain('— Financial Totals (full election 2026: 2021-01-01 – 2026-10-14) —');
      expect(text).toContain('election_full=true');
      expect(structured).not.toHaveProperty('notice');
    });

    it('reads the two-year cycle alone with election_full: false', async () => {
      const { structured, text } = await lookup({ cycle: 2026, election_full: false }, [
        TWO_YEAR_2026,
      ]);

      expect(mockService.getAllCandidateTotals.mock.calls[0]![0]).toMatchObject({
        cycle: 2026,
        election_full: false,
      });
      expect(structured.search_criteria).toMatchObject({ election_full: false });
      expect(structured.totals).toEqual([expect.objectContaining({ receipts: 115_904_485.77 })]);
      expect(text).toContain('— Financial Totals (two-year cycle 2026: 2025-01-01 – 2026-10-14) —');
      expect(text).toContain('election_full=false');
    });

    it('reports a coverage date OpenFEC leaves null as unknown', async () => {
      const { text } = await lookup({}, [
        {
          candidate_id: 'S8GA00180',
          cycle: 1988,
          election_year: 1988,
          is_election: true,
          receipts: 0,
          coverage_start_date: null,
          coverage_end_date: null,
        },
      ]);

      expect(text).toContain('— Financial Totals (full election 1988: unknown – unknown) —');
    });

    it('names a candidate with no full-election row, with its election years and election_full: false', async () => {
      const { structured, text } = await lookup({ cycle: 2024 }, []);

      expect(structured.notice).toBe(
        "No full-election financial totals row for cycle 2024: S8GA00180 (election years 2020, 2026). OpenFEC files full-election totals only under one of a candidate's election years, covering the whole period that year closes: pass one of those years as cycle, or election_full: false for the two-year cycle's own totals.",
      );
      expect(text).toContain(structured.notice);
    });

    it('names a candidate with no row on file under the full-election default without a year', async () => {
      const { structured } = await lookup({}, [], ossoff({ election_years: undefined }));

      expect(structured.notice).toBe(
        'No full-election financial totals row on file: S8GA00180 (no election years on its record). Pass election_full: false to read two-year cycle rows instead.',
      );
    });

    it('names a candidate with no two-year row under election_full: false', async () => {
      const { structured, text } = await lookup({ cycle: 2028, election_full: false }, []);

      expect(structured.notice).toBe('No two-year financial totals row for cycle 2028: S8GA00180.');
      expect(text).toContain(structured.notice);
    });

    it('names each search-page candidate a complete walk found no row for, after the odd-cycle sentence, in one notice', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 3 },
        results: [
          candidateRecord({ candidate_id: 'S2CA01110', name: 'SMITH, A' }),
          candidateRecord({ candidate_id: 'S8MO00301', name: 'SMITH, B', election_years: [2018] }),
          candidateRecord({ candidate_id: 'H4TX00001', name: 'SMITH, C' }),
        ],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [{ ...FULL_2026, candidate_id: 'S2CA01110', cycle: 2024, election_year: 2024 }],
        complete: true,
      });

      const result = await runToolContract(searchCandidates, {
        query: 'smith',
        cycle: 2023,
        include_totals: true,
      });

      const { notice } = result.structuredContent as { notice?: string };
      expect(notice).toBe(
        "Cycle 2023 maps to 2024: FEC cycles are named for their even closing year, and 2024 covers January 2023 – December 2024. No full-election financial totals row for cycle 2024: S8MO00301 (election years 2018), H4TX00001 (no election years on its record). OpenFEC files full-election totals only under one of a candidate's election years, covering the whole period that year closes: pass one of those years as cycle, or election_full: false for the two-year cycle's own totals.",
      );
      expect(contentText(result)).toContain(notice);
    });

    it('names no candidate when the walk ended early, keeping the incomplete-totals notice alone', async () => {
      mockService.searchCandidates.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 2 },
        results: [
          candidateRecord({ candidate_id: 'S2CA01110', name: 'SMITH, A' }),
          candidateRecord({ candidate_id: 'S8MO00301', name: 'SMITH, B' }),
        ],
      });
      mockService.getAllCandidateTotals.mockResolvedValueOnce({
        results: [{ ...FULL_2026, candidate_id: 'S2CA01110' }],
        complete: false,
      });

      const result = await runToolContract(searchCandidates, {
        query: 'smith',
        include_totals: true,
      });

      const { notice } = result.structuredContent as { notice?: string };
      expect(notice).toMatch(/^Financial totals are incomplete/);
      expect(notice).not.toContain('S8MO00301');
    });

    it('rejects election_full on a direct lookup without totals, before any request', async () => {
      const err = await contractFailure(searchCandidates, {
        candidate_id: 'S8GA00180',
        include_totals: false,
        election_full: true,
      });

      expect(err.data).toMatchObject({
        reason: 'inputs_not_applicable_to_id_lookup',
        inapplicable_inputs: ['election_full'],
        supported_inputs: ['candidate_id', 'include_totals'],
      });
      expect(err.data.recovery?.hint).toContain('election_full');
      expect(mockService.getCandidate).not.toHaveBeenCalled();
      expect(mockService.getAllCandidateTotals).not.toHaveBeenCalled();
    });

    it.each([
      ['omitted', {}],
      ['false', { include_totals: false }],
    ])(
      'rejects election_full on a search with include_totals %s, naming include_totals, before any request',
      async (_label, totalsFlag) => {
        const err = await contractFailure(searchCandidates, {
          query: 'smith',
          election_full: false,
          ...totalsFlag,
        });

        expect(err.code).toBe(JsonRpcErrorCode.ValidationError);
        expect(err.message).toContain('include_totals');
        expect(err.data).toMatchObject({
          reason: 'election_full_without_totals',
          field: 'election_full',
          value: false,
        });
        expect(err.data.recovery?.hint).toContain('include_totals');
        expect(mockService.searchCandidates).not.toHaveBeenCalled();
        expect(mockService.getAllCandidateTotals).not.toHaveBeenCalled();
      },
    );

    it('says which period each election_full value covers in the input, output, and notice descriptions', () => {
      const { cycle, election_full } = searchCandidates.input.shape;
      for (const description of [cycle.description, election_full.description]) {
        expect(description).toContain('full election period');
        expect(description).toContain('two-year cycle');
      }
      expect(election_full.description).toContain('six years');
      expect(searchCandidates.output.shape.totals.description).toContain('is_election');
      expect(searchCandidates.enrichment?.notice?.description).toContain('no totals row');
    });
  });
});
