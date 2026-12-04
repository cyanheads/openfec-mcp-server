/**
 * @fileoverview Prompt template for structured analysis of a candidate's financial position.
 * Covers fundraising trajectory, burn rate, cash reserves, donor composition,
 * and opponent comparison.
 * @module src/mcp-server/prompts/definitions/campaign-analysis.prompt
 */

import { prompt, z } from '@cyanheads/mcp-ts-core';
import { toEvenCycleText } from '@/mcp-server/tools/definitions/utils/election-cycle.js';

export const campaignAnalysisPrompt = prompt('openfec_campaign_analysis', {
  description: `Structured analysis of a candidate's financial position — fundraising trajectory, burn rate, cash reserves, donor composition, and opponent comparison.`,
  args: z
    .object({
      candidate_name: z
        .string()
        .optional()
        .describe('Candidate name to analyze. Provide this or candidate_id.'),
      candidate_id: z
        .string()
        .optional()
        .describe('FEC candidate ID (e.g., P00003392). Provide this or candidate_name.'),
      cycle: z
        .string()
        .optional()
        .describe(
          'Election cycle year (e.g., 2024); an odd year maps to the even cycle that contains it. Defaults to current cycle.',
        ),
    })
    .refine((args) => Boolean(args.candidate_id || args.candidate_name), {
      message: 'Provide candidate_id or candidate_name to identify the candidate to analyze.',
      path: ['candidate_id'],
    }),
  generate: (args) => {
    const target = args.candidate_id
      ? `candidate ID ${args.candidate_id}`
      : args.candidate_name
        ? `"${args.candidate_name}"`
        : 'the specified candidate';
    const { cycle, notice } = toEvenCycleText(args.cycle);
    const cycleNote = cycle ? ` for the ${cycle} cycle` : '';
    const cycleRule = cycle
      ? `\n\n${notice ? `${notice} ` : ''}Pass cycle=${cycle} on every call that accepts it — itemized Schedule A/B/E queries fall back to the current cycle when it is omitted — and read search_criteria on each response to confirm the filters that were applied.`
      : '';

    return [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Perform a structured campaign finance analysis of ${target}${cycleNote}. Use OpenFEC tools to build a complete financial picture.${cycleRule}

## 1. Candidate Overview
Use openfec_search_candidates with include_totals=true to get:
- Total receipts, disbursements, cash on hand, debt
- Coverage period dates
- The candidate record's office, state, and district — steps 2 and 5 need all three

These totals cover the candidate's full election period — six years for a Senate candidate, four for a presidential one, two for a House one — unless you pass election_full: false for one two-year cycle; the committee totals in step 2 are per two-year cycle, so compare like periods. A full-period row exists only under one of the candidate's election years: when the cycle has none, the notice lists those years — pass one of them as cycle, or election_full: false for this cycle's own totals.

## 2. Find the Principal Committee
Use openfec_lookup_elections (mode: search) to resolve the cycle's principal campaign committee, before any committee-financial call. It requires office and cycle, plus state for a Senate race and both state and district for a House race — take them from the candidate record in step 1. Find the candidate's row (a large race can span several pages) and use its candidate_pcc_id and candidate_pcc_name for the contribution and disbursement queries in steps 3 and 4. Do not treat openfec_search_committees' designation as that answer: it reflects each committee's current designation, so a principal committee since redesignated drops out of a designation=P filter. Use openfec_search_committees with the candidate_id only for related committees such as leadership PACs and joint fundraising committees.

Then use openfec_get_committee_totals (mode: single) with that candidate_pcc_id as committee_id, omitting cycle and setting per_page to 100 on this one call so every cycle the committee has filed comes back on one page; a notice on the result names any cycles OpenFEC could not serve. That series is the trajectory step 7 asks about. Each row carries that cycle's committee_type, committee_designation, and committee_name, so a committee that changed type — a campaign committee converted to a PAC, say — returns rows from both sides of the change: build the trajectory from the cycles the committee served this candidate, and label the rest by their type and name rather than reading them as campaign fundraising.

## 3. Fundraising Analysis
Use openfec_search_contributions with the principal committee_id:
- **Size breakdown** (mode: by_size): What share comes from small vs. large donors?
- **Geographic reach** (mode: by_state): Where is financial support concentrated?
- **Industry patterns** (mode: by_employer): Which employers/industries are top sources?

## 4. Burn Rate & Spending
Use openfec_search_disbursements with the principal committee_id:
- **Purpose breakdown** (mode: by_purpose): Media buys, consulting, payroll, fundraising, travel
- **Top recipients** (mode: by_recipient): Where is the money going?
- Calculate burn rate: disbursements / receipts

## 5. Competitive Position
Use openfec_lookup_elections to find all candidates in the race — the step 2 search already returned them, so reuse it rather than repeating the call. It requires office and cycle, plus state for a Senate race and both state and district for a House race — take them from the candidate record in step 1:
- Compare total raised, cash on hand, and burn rates
- Identify financial advantages and gaps

## 6. Outside Money Context
Use openfec_search_expenditures with the candidate_id:
- Total independent expenditure support vs. opposition: take the per-committee totals from mode: by_candidate (largest first, periodic reports only), and in the current cycle add the 24/48-hour notices (mode: itemized, is_notice: true) dated after each spender's last periodic report, which those totals do not include yet. A by_candidate row with committee_id null is real spending by a spender with no committee record in the cycle: the notice gives its total and the election_full: false calls that name it
- Key outside groups involved
- Never sum an itemized page that mixes 24/48-hour notices with periodic-report rows: most notice spending is reported again on the next periodic report. Pass is_notice: false for report rows alone, and leave memo entries (memo_code "X") out of any sum

Then use openfec_search_coordinated_expenditures with the candidate_id. Schedule F is party money spent on the candidate's behalf in coordination with the campaign, under its own statutory limit — legally distinct from independent expenditure and absent from the query above, so party support is understated without it.

## 7. Assessment
Synthesize into a financial health assessment:
- **Fundraising trajectory**: Growing, flat, or declining?
- **Donor base health**: Broad grassroots vs. maxed-out large donors?
- **Cash position**: Sufficient for the remaining campaign period?
- **Spending efficiency**: Appropriate allocation across categories?
- **Competitive standing**: Financial position relative to opponents?
- **Key risks**: Debt levels, donor concentration, spending sustainability`,
        },
      },
    ];
  },
});
