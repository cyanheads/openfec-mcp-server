/**
 * @fileoverview Tests for the search-filings tool — handler passthrough, the
 * version filter and form_type checks, and format rendering.
 * @module tests/mcp-server/tools/definitions/search-filings.tool.test
 */

import { type ContentBlock, z } from '@cyanheads/mcp-ts-core';
import type { McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockService = {
  searchCandidates: vi.fn(),
  getCandidate: vi.fn(),
  getCandidateTotals: vi.fn(),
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

import { searchFilings } from '@/mcp-server/tools/definitions/search-filings.tool.js';
import { asParsed, HOSTILE_HEADER, readBack } from './markdown-readback.js';

const PAGE = { page: 1, pages: 1, count: 0, per_page: 20 };

/** Narrows the first `format()` block to its text payload. */
const formatText = (blocks: ContentBlock[]): string => {
  const [block] = blocks;
  if (block?.type !== 'text') throw new Error('format() did not return a text block');
  return block.text;
};

const makeCtx = () => createMockContext({ errors: searchFilings.errors });

/** Every text block of an assembled tool result, joined. */
const contentText = (result: Awaited<ReturnType<typeof runToolContract>>): string =>
  (result.content as ContentBlock[])
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('\n');

describe('searchFilings', () => {
  let ctx: ReturnType<typeof makeCtx>;

  beforeEach(() => {
    ctx = makeCtx();
    vi.clearAllMocks();
  });

  describe('handler', () => {
    it('rejects an inverted receipt-date range before dispatch', async () => {
      const input = searchFilings.input.parse({
        min_receipt_date: '2024-12-31',
        max_receipt_date: '2024-01-01',
      });
      const err = (await Promise.resolve(searchFilings.handler(input, ctx)).catch(
        (e: unknown) => e,
      )) as McpError;

      expect(err.data).toMatchObject({
        reason: 'invalid_range',
        min_field: 'min_receipt_date',
        max_field: 'max_receipt_date',
      });
      expect(mockService.searchFilings).not.toHaveBeenCalled();
    });

    it('rejects a malformed receipt date before dispatch', async () => {
      const input = searchFilings.input.parse({ min_receipt_date: '01/01/2024' });
      const err = (await Promise.resolve(searchFilings.handler(input, ctx)).catch(
        (e: unknown) => e,
      )) as McpError;

      expect(err.data).toMatchObject({
        reason: 'invalid_date',
        field: 'min_receipt_date',
      });
      expect(mockService.searchFilings).not.toHaveBeenCalled();
    });

    it('returns filings with pagination', async () => {
      const filings = [
        { form_type: 'F3', committee_name: 'FRIENDS OF TEST', committee_id: 'C00000001' },
        { form_type: 'F3X', committee_name: 'PAC FOR GOOD', committee_id: 'C00000002' },
      ];
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 2 },
        results: filings,
      });

      const input = searchFilings.input.parse({});
      const result = await searchFilings.handler(input, ctx);

      expect(result.results).toEqual(filings);
      expect(result.pagination.count).toBe(2);
      expect(getEnrichment(ctx).totalCount).toBe(2);
      expect(getEnrichment(ctx).notice).toBeUndefined();
      expect(result.search_criteria).toBeDefined();
    });

    it('echoes the applied filters on a non-empty response', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [{ form_type: 'F3P', committee_id: 'C00703975' }],
      });

      const input = searchFilings.input.parse({ committee_id: 'C00703975', form_type: 'F3P' });
      const result = await searchFilings.handler(input, ctx);

      expect(result.search_criteria).toMatchObject({
        committee_id: 'C00703975',
        form_type: 'F3P',
      });
      expect(result.search_criteria).not.toHaveProperty('page');
    });

    it('sets enrichment notice when search returns empty results', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 0 },
        results: [],
      });

      const input = searchFilings.input.parse({ form_type: 'F99' });
      await searchFilings.handler(input, ctx);

      expect(getEnrichment(ctx).totalCount).toBe(0);
      expect(getEnrichment(ctx).notice).toBeDefined();
      expect(getEnrichment(ctx).notice).toContain('No filings matched');
    });

    it('passes all filter params correctly', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: PAGE,
        results: [],
      });

      const input = searchFilings.input.parse({
        committee_id: 'C00000001',
        candidate_id: 'P00003392',
        filer_name: 'BIDEN',
        form_type: 'F3P',
        report_type: 'Q1',
        report_year: 2024,
        cycle: 2024,
        is_amended: false,
        most_recent: false,
        min_receipt_date: '2024-01-01',
        max_receipt_date: '2024-06-30',
        page: 2,
        per_page: 50,
      });

      await searchFilings.handler(input, ctx);

      const callArgs = mockService.searchFilings.mock.calls[0]![0];
      expect(callArgs).toMatchObject({
        committee_id: 'C00000001',
        candidate_id: 'P00003392',
        q_filer: 'BIDEN',
        form_type: 'F3P',
        report_type: 'Q1',
        report_year: 2024,
        cycle: 2024,
        is_amended: false,
        most_recent: false,
        min_receipt_date: '2024-01-01',
        max_receipt_date: '2024-06-30',
        page: 2,
        per_page: 50,
      });
    });
  });

  /**
   * OpenFEC versions filings through two flags that disagree on which rows
   * they cover: `most_recent` is null on every F6 notice and on most F5
   * 24/48-hour reports, and `is_amended` is null on some current filings of
   * other forms. Either value of a filter drops its null rows.
   */
  describe('version filter', () => {
    /** The version flags a record carries; an undefined flag is one the request leaves out. */
    const version = (rec: Record<string, unknown>) => ({
      is_amended: rec.is_amended,
      most_recent: rec.most_recent,
    });

    const sent = async (args: Record<string, unknown>) => {
      mockService.searchFilings.mockResolvedValueOnce({ pagination: PAGE, results: [] });
      const result = await runToolContract(searchFilings, args);
      expect(result.isError).toBeFalsy();
      const { search_criteria } = result.structuredContent as {
        search_criteria: Record<string, unknown>;
      };
      return {
        params: version(mockService.searchFilings.mock.calls[0]![0] as Record<string, unknown>),
        echoed: version(search_criteria),
      };
    };

    it.each([
      ['F6', { form_type: 'F6', cycle: 2026 }, { is_amended: false }],
      ['F5', { form_type: 'F5', cycle: 2026 }, { is_amended: false }],
      ['lowercase f6', { form_type: 'f6' }, { is_amended: false }],
      ['lowercase f5', { form_type: 'f5' }, { is_amended: false }],
      ['F3P', { committee_id: 'C00703975', form_type: 'F3P' }, { most_recent: true }],
      ['F6 left out with "-"', { form_type: '-F6' }, { most_recent: true }],
      ['no form_type', { committee_id: 'C00703975' }, { most_recent: true }],
    ])('with neither flag, %s sends and echoes %j', async (_label, args, expected) => {
      const { params, echoed } = await sent(args);

      expect(params).toEqual(expected);
      expect(echoed).toEqual(expected);
    });

    it.each([
      ['is_amended: true alone', { form_type: 'F3P', is_amended: true }, { is_amended: true }],
      ['is_amended: false alone', { form_type: 'F3P', is_amended: false }, { is_amended: false }],
      [
        'most_recent: true over the F6 default',
        { form_type: 'F6', most_recent: true },
        { most_recent: true },
      ],
      [
        'most_recent: false alone',
        { committee_id: 'C00703975', most_recent: false },
        { most_recent: false },
      ],
      [
        'both flags',
        { form_type: 'F6', is_amended: true, most_recent: false },
        { is_amended: true, most_recent: false },
      ],
    ])('sends %s as given, adding no default', async (_label, args, expected) => {
      const { params, echoed } = await sent(args);

      expect(params).toEqual(expected);
      expect(echoed).toEqual(expected);
    });

    it('advertises neither flag with a default', () => {
      const schema = z.toJSONSchema(searchFilings.input, { io: 'input' }) as {
        properties: Record<string, Record<string, unknown>>;
      };

      expect(schema.properties.most_recent).toBeDefined();
      expect(schema.properties.most_recent).not.toHaveProperty('default');
      expect(schema.properties.is_amended).not.toHaveProperty('default');
    });

    /** OpenFEC answers form_type F6 with most_recent (either value) with no rows. */
    it('points an empty F6 search sent with most_recent at most_recent on both surfaces', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, pages: 0 },
        results: [],
      });

      const result = await runToolContract(searchFilings, {
        form_type: 'f6',
        cycle: 2025,
        most_recent: true,
      });

      const hint =
        'OpenFEC leaves most_recent unset on F6 notices and most F5 24/48-hour reports, so most_recent matches few or none of them: drop it to search current versions by is_amended: false, or pass is_amended: true for superseded ones.';
      const { notice } = result.structuredContent as { notice: string };
      expect(notice).toBe(
        `Cycle 2025 maps to 2026: FEC cycles are named for their even closing year, and 2026 covers January 2025 – December 2026. No filings matched. ${hint}`,
      );
      expect(formatText(searchFilings.format!(result.structuredContent as never))).toContain(hint);
      expect(contentText(result)).not.toContain('Try removing the form_type');
    });

    it.each([
      ['F6 with the default version filter', { form_type: 'F6' }],
      ['F3X with most_recent', { form_type: 'F3X', most_recent: true }],
    ])('keeps the broadening guidance on an empty %s search', async (_label, args) => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, pages: 0 },
        results: [],
      });

      const result = await runToolContract(searchFilings, args);

      expect((result.structuredContent as { notice: string }).notice).toContain(
        'No filings matched. Try removing the form_type or report_type filter',
      );
      expect(contentText(result)).toContain('Try removing the form_type or report_type filter');
      expect(contentText(result)).not.toContain('most_recent unset');
    });
  });

  /**
   * OpenFEC reads form_type as one literal code: a list or any other
   * punctuation answers 200 with no rows, and a bare or doubled "-" answers
   * with every filing. A single code in any case, and one left out with a
   * leading "-", it answers correctly.
   */
  describe('form_type', () => {
    it.each([
      'F3X,F6',
      'F3X, F6',
      'F3X F6',
      'F3X;F6',
      'F3X|F6',
      'F3X/F6',
      'F3X+F6',
      'F3X&F6',
      '["F3X","F6"]',
      '-F3X,-F6',
      '-',
      '--F3X',
    ])('rejects %j before any request, naming form_type', async (value) => {
      const result = await runToolContract(searchFilings, { form_type: value, cycle: 2026 });

      expect(result.isError).toBe(true);
      const { error } = result.structuredContent as {
        error: {
          message: string;
          data: { reason: string; field: string; value: string; recovery: { hint: string } };
        };
      };
      expect(error.data).toMatchObject({ reason: 'invalid_form_type', field: 'form_type', value });
      expect(error.message).toContain('one form per call');
      expect(contentText(result)).toContain(error.data.recovery.hint);
      expect(mockService.searchFilings).not.toHaveBeenCalled();
    });

    it.each(['-', '--F3X'])(
      'never tells a caller who sent %j that OpenFEC would have matched no filing',
      async (value) => {
        const result = await runToolContract(searchFilings, { form_type: value });

        const { message } = (result.structuredContent as { error: { message: string } }).error;
        expect(message).toContain('every filing');
        expect(message).not.toContain('matches no filing');
      },
    );

    it.each([
      ['F3X', 'F3X'],
      ['f3x', 'f3x'],
      ['-F3X', '-F3X'],
      [' F6 ', 'F6'],
      ['\tF3P\n', 'F3P'],
    ])('sends %j as %j and echoes it', async (value, expected) => {
      mockService.searchFilings.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      const result = await runToolContract(searchFilings, { form_type: value });

      expect(result.isError).toBeFalsy();
      expect(mockService.searchFilings.mock.calls[0]![0]).toMatchObject({ form_type: expected });
      expect(
        (result.structuredContent as { search_criteria: Record<string, unknown> }).search_criteria,
      ).toMatchObject({ form_type: expected });
    });

    it('applies the F6 version default to a value trimmed to F6', async () => {
      mockService.searchFilings.mockResolvedValueOnce({ pagination: PAGE, results: [] });

      await runToolContract(searchFilings, { form_type: ' f6 ' });

      const params = mockService.searchFilings.mock.calls[0]![0] as Record<string, unknown>;
      expect(params).toMatchObject({ form_type: 'f6', is_amended: false });
      expect(params.most_recent).toBeUndefined();
    });
  });

  describe('format', () => {
    it('renders the criteria echo on a non-empty response', () => {
      const blocks = searchFilings.format!({
        results: [{ form_type: 'F3P', committee_id: 'C00703975' }],
        pagination: { ...PAGE, count: 1 },
        search_criteria: { committee_id: 'C00703975', form_type: 'F3P' },
      });

      expect(formatText(blocks)).toContain(
        '_Search criteria: committee_id=C00703975 · form_type=F3P_',
      );
    });

    it('renders filing info with form type, committee, report, and financials', () => {
      const blocks = searchFilings.format!({
        results: [
          {
            form_type: 'F3P',
            committee_name: 'BIDEN FOR PRESIDENT',
            committee_id: 'C00703975',
            report_type_full: 'YEAR-END',
            report_year: 2024,
            receipt_date: '2024-02-01',
            candidate_name: 'BIDEN, JOSEPH R JR',
            total_receipts: 150_000_000,
            total_disbursements: 120_000_000,
            cash_on_hand_end_period: 30_000_000,
            debts_owed_by_committee: 500_000,
            coverage_start_date: '2024-01-01',
            coverage_end_date: '2024-06-30',
          },
        ],
        pagination: { ...PAGE, count: 1 },
        search_criteria: { candidate_id: 'P00003392', cycle: 2024 },
      });

      const text = formatText(blocks);
      expect(text).toContain('**F3P**');
      expect(text).toContain('BIDEN FOR PRESIDENT');
      expect(text).toContain('C00703975');
      expect(text).toContain('YEAR-END');
      expect(text).toContain('total_receipts:');
      expect(text).toContain('total_disbursements:');
      expect(text).toContain('cash_on_hand_end_period:');
      expect(text).toContain('debts_owed_by_committee:');
      expect(text).toContain('BIDEN, JOSEPH R JR');
      expect(text).toContain('coverage_start_date: 2024-01-01');
      expect(text).toContain('coverage_end_date: 2024-06-30');
    });

    it('heads a superseded version as superseded and keeps its version fields and PDF link', () => {
      const blocks = searchFilings.format!({
        results: [
          {
            form_type: 'F3',
            committee_name: 'TEST COMMITTEE',
            committee_id: 'C00000001',
            file_number: 1_000_001,
            is_amended: true,
            most_recent: false,
            amendment_indicator: 'N',
            most_recent_file_number: 1_000_002,
            pdf_url: 'https://docquery.fec.gov/pdf/123/202401019999.pdf',
          },
        ],
        pagination: { ...PAGE, count: 1 },
        search_criteria: { committee_id: 'C00000001' },
      });

      const text = formatText(blocks);
      expect(text).toContain(
        '**F3** — TEST COMMITTEE (C00000001) · superseded by 1000002\n  file_number: 1000001',
      );
      expect(text).toContain('is_amended: true');
      expect(text).toContain('amendment_indicator: N');
      expect(text).toContain('most_recent_file_number: 1000002');
      expect(text).toContain('pdf_url: https://docquery.fec.gov/pdf/123/202401019999.pdf');
    });

    it('reads every upstream value in the record header back exactly', () => {
      const blocks = searchFilings.format!({
        results: [
          {
            form_type: HOSTILE_HEADER,
            committee_name: HOSTILE_HEADER,
            committee_id: HOSTILE_HEADER,
            receipt_date: '2024-02-01',
          },
        ],
        pagination: { ...PAGE, count: 1 },
        search_criteria: {},
      });

      const parsed = readBack(formatText(blocks));
      const value = asParsed(HOSTILE_HEADER);
      expect(parsed.blocks[0]?.lines).toEqual([
        `${value} — ${value} (${value})`,
        'receipt_date: 2024-02-01',
      ]);
      expect(parsed.html).toEqual([]);
      expect(parsed.links).toEqual([]);
    });

    it('reads a superseded header back exactly, marker included', () => {
      const blocks = searchFilings.format!({
        results: [
          {
            form_type: HOSTILE_HEADER,
            committee_name: HOSTILE_HEADER,
            committee_id: HOSTILE_HEADER,
            file_number: 1841738,
            is_amended: true,
            most_recent_file_number: 1890549,
          },
        ],
        pagination: { ...PAGE, count: 1 },
        search_criteria: {},
      });

      const parsed = readBack(formatText(blocks));
      const value = asParsed(HOSTILE_HEADER);
      expect(parsed.blocks[0]?.lines[0]).toBe(
        `${value} — ${value} (${value}) · superseded by 1890549`,
      );
      expect(parsed.html).toEqual([]);
      expect(parsed.links).toEqual([]);
    });

    /**
     * The marker keys on `is_amended`, not `most_recent`: OpenFEC marks some
     * current paper filings `most_recent: false`, and leaves the replacement's
     * number unrecorded on superseded F6 notices.
     */
    describe('version marker', () => {
      const header = (row: Record<string, unknown>): string | undefined =>
        readBack(
          formatText(
            searchFilings.format!({
              results: [
                {
                  form_type: 'F3P',
                  committee_name: 'HARRIS FOR PRESIDENT',
                  committee_id: 'C00703975',
                  ...row,
                },
              ],
              pagination: { ...PAGE, count: 1 },
              search_criteria: {},
            }),
          ),
        ).blocks[0]?.lines[0];

      it.each([
        [
          'names the replacement when most_recent_file_number differs',
          {
            file_number: 1841738,
            is_amended: true,
            most_recent: false,
            most_recent_file_number: 1890549,
          },
          'F3P — HARRIS FOR PRESIDENT (C00703975) · superseded by 1890549',
        ],
        [
          'stays unnamed when most_recent_file_number is the row itself',
          {
            file_number: 2048419,
            is_amended: true,
            most_recent: true,
            most_recent_file_number: 2048419,
          },
          'F3P — HARRIS FOR PRESIDENT (C00703975) · superseded',
        ],
        [
          'stays unnamed when most_recent_file_number is absent',
          { file_number: 2048419, is_amended: true },
          'F3P — HARRIS FOR PRESIDENT (C00703975) · superseded',
        ],
        [
          'names the replacement of a row with no file_number',
          { is_amended: true, most_recent_file_number: 1890549 },
          'F3P — HARRIS FOR PRESIDENT (C00703975) · superseded by 1890549',
        ],
        [
          'leaves a current version unmarked',
          {
            file_number: 1890549,
            is_amended: false,
            most_recent: true,
            most_recent_file_number: 1890549,
          },
          'F3P — HARRIS FOR PRESIDENT (C00703975)',
        ],
        [
          'leaves a current paper filing marked most_recent: false unmarked',
          { file_number: -1004064, most_recent: false, most_recent_file_number: -1004064 },
          'F3P — HARRIS FOR PRESIDENT (C00703975)',
        ],
      ])('%s', (_label, row, expected) => {
        expect(header(row)).toBe(expected);
      });

      it('marks content[] only, leaving the structuredContent row as upstream sent it', async () => {
        const superseded = {
          form_type: 'F3P',
          committee_name: 'HARRIS FOR PRESIDENT',
          committee_id: 'C00703975',
          file_number: 1841738,
          is_amended: true,
          most_recent: false,
          amendment_indicator: 'N',
          most_recent_file_number: 1890549,
        };
        mockService.searchFilings.mockResolvedValueOnce({
          pagination: { ...PAGE, count: 1 },
          results: [superseded],
        });

        const result = await runToolContract(searchFilings, {
          committee_id: 'C00703975',
          cycle: 2024,
          form_type: 'F3P',
          is_amended: true,
        });

        expect((result.structuredContent as { results: unknown[] }).results).toEqual([superseded]);
        expect(contentText(result)).toContain(
          '**F3P** — HARRIS FOR PRESIDENT (C00703975) · superseded by 1890549\n',
        );
      });
    });

    it('renders empty state', () => {
      const blocks = searchFilings.format!({
        results: [],
        pagination: PAGE,
        search_criteria: { filer_name: 'NOSUCHFILER' },
      });

      expect(formatText(blocks)).toContain('No results found');
    });
  });

  describe('exhausted position', () => {
    it('reports a page past the end as exhausted on both surfaces', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { page: 9, pages: 2, count: 24, per_page: 20 },
        results: [],
      });

      const input = searchFilings.input.parse({ committee_id: 'C00703975', page: 9 });
      const result = await searchFilings.handler(input, ctx);

      expect(result.pagination).toMatchObject({ page: 9, pages: 2, count: 24 });
      expect(getEnrichment(ctx).notice).toContain('Page 9 is past the last page');
      expect(getEnrichment(ctx).notice).not.toContain('No filings matched');

      const text = formatText(searchFilings.format!(result));
      expect(text).toContain('No results at this position.');
      expect(text).toContain('24 total');
      expect(text).not.toContain('No results found');
    });

    it('keeps zero-match guidance when nothing matched at all', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { page: 1, pages: 0, count: 0, per_page: 20 },
        results: [],
      });

      const input = searchFilings.input.parse({ form_type: 'F99' });
      const result = await searchFilings.handler(input, ctx);

      expect(getEnrichment(ctx).notice).toContain('No filings matched');

      const text = formatText(searchFilings.format!(result));
      expect(text).toContain('No results found.');
      expect(text).not.toContain('No results at this position');
    });
  });

  describe('approximate counts', () => {
    const filing = { form_type: 'F3X', committee_name: 'ACTBLUE', committee_id: 'C00401224' };

    it('marks an inexact count as approximate on both surfaces', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: {
          page: 1,
          pages: 2_623_224,
          count: 2_623_224,
          per_page: 1,
          is_count_exact: false,
        },
        results: [filing],
      });

      const input = searchFilings.input.parse({ per_page: 1 });
      const result = await searchFilings.handler(input, ctx);

      expect(result.pagination.count_is_approximate).toBe(true);
      expect(formatText(searchFilings.format!(result))).toContain('≈2623224 total (approximate)');
      expect(getEnrichment(ctx).notice).toContain('upstream estimate');
    });

    it.each([
      ['an exact count', true],
      ['a count whose exactness upstream never declared', undefined],
    ])('renders %s as a plain total', async (_label, exact) => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: {
          page: 1,
          pages: 1,
          count: 3,
          per_page: 20,
          ...(exact === undefined ? {} : { is_count_exact: exact }),
        },
        results: [filing],
      });

      const input = searchFilings.input.parse({ committee_id: 'C00401224' });
      const result = await searchFilings.handler(input, ctx);

      expect(result.pagination.count_is_approximate).toBeUndefined();

      const text = formatText(searchFilings.format!(result));
      expect(text).toContain('Page 1 of 1 · 3 total · 20 per page');
      expect(text).not.toContain('approximate');
    });
  });

  describe('odd cycle', () => {
    const filing = {
      form_type: 'F3P',
      committee_name: 'HARRIS FOR PRESIDENT',
      committee_id: 'C00703975',
    };

    const call = async (input: Record<string, unknown>) => {
      const result = await runToolContract(searchFilings, input);
      expect(result.isError).toBeFalsy();
      const structured = result.structuredContent as {
        notice?: string;
        search_criteria: Record<string, unknown>;
      };
      const text = (result.content as ContentBlock[])
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('\n');
      return { structured, text };
    };

    /** OpenFEC answers an odd year with no rows, which read as a committee that filed nothing. */
    it('searches the even cycle containing an odd year and leads the notice with the mapping', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 400, pages: 20, is_count_exact: false },
        results: [filing],
      });

      const { structured, text } = await call({ committee_id: 'C00703975', cycle: 2023 });

      expect(mockService.searchFilings.mock.calls[0]![0]).toMatchObject({ cycle: 2024 });
      expect(structured.search_criteria).toMatchObject({ cycle: 2024 });
      const mapping =
        'Cycle 2023 maps to 2024: FEC cycles are named for their even closing year, and 2024 covers January 2023 – December 2024.';
      expect(structured.notice).toBe(
        `${mapping} The total is an upstream estimate, not a tally — treat it as an order of magnitude, not a figure to quote.`,
      );
      expect(text).toContain(mapping);
    });

    it('searches an even cycle as sent, with no notice', async () => {
      mockService.searchFilings.mockResolvedValueOnce({
        pagination: { ...PAGE, count: 1 },
        results: [filing],
      });

      const { structured, text } = await call({ committee_id: 'C00703975', cycle: 2024 });

      expect(mockService.searchFilings.mock.calls[0]![0]).toMatchObject({ cycle: 2024 });
      expect(structured.search_criteria).toMatchObject({ cycle: 2024 });
      expect(structured).not.toHaveProperty('notice');
      expect(text).not.toContain('maps to');
    });
  });
});
