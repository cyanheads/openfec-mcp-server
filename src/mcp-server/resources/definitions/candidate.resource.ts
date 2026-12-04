/**
 * @fileoverview Resource for fetching a candidate profile by FEC candidate ID.
 * URI: openfec://candidate/{candidate_id}
 * @module src/mcp-server/resources/definitions/candidate.resource
 */

import { resource, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { validateCandidateId } from '@/mcp-server/tools/definitions/utils/id-validators.js';
import { getOpenFecService } from '@/services/openfec/openfec-service.js';

export const candidateResource = resource('openfec://candidate/{candidate_id}', {
  name: 'FEC Candidate Profile',
  description:
    "Fetch a federal candidate profile with financial totals and principal_committees. The totals are the candidate's latest election, covering its full election period — six years for a Senate candidate, four for a presidential one, two for a House one — between coverage_start_date and coverage_end_date, and election_full: true marks them; for one two-year cycle, use openfec_search_candidates with election_full: false. principal_committees lists committees by their current designation, with no cycle — it can include past campaigns' committees and miss one since redesignated. For a given cycle's principal committee, use openfec_lookup_elections (mode: search) and read candidate_pcc_id. Candidate IDs start with H (House), S (Senate), or P (President) followed by exactly eight letters or digits.",
  mimeType: 'application/json',
  params: z.object({
    candidate_id: z
      .string()
      .describe(
        'FEC candidate ID: H, S, or P followed by exactly eight letters or digits (e.g., P00003392, H2CO07170, S4AZ00345).',
      ),
  }),

  errors: [
    {
      reason: 'candidate_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No candidate exists for the supplied candidate_id',
      recovery:
        'Verify the candidate_id format (H/S/P + eight letters or digits) or look up the candidate by name via openfec_search_candidates.',
    },
  ],

  async handler(params, ctx) {
    validateCandidateId(params.candidate_id);

    const fec = getOpenFecService();
    /** OpenFEC's own default, sent so the label below names what was read. */
    const [candidateResult, totalsResult, committeesResult] = await Promise.all([
      fec.getCandidate(params.candidate_id, ctx),
      fec.getCandidateTotals({ candidate_id: params.candidate_id, election_full: true }, ctx),
      fec.getCandidateCommittees(params.candidate_id, { designation: 'P' }, ctx),
    ]);

    const candidate = candidateResult.results[0];
    if (!candidate) {
      throw ctx.fail('candidate_not_found', `Candidate ${params.candidate_id} not found.`, {
        candidate_id: params.candidate_id,
      });
    }

    const totals = totalsResult.results[0];
    const principal_committees = committeesResult.results;

    ctx.log.info('Candidate resource fetched', { candidate_id: params.candidate_id });
    /** The totals stay top-level beside the label; nesting them would move fields callers read. */
    return {
      ...candidate,
      ...(totals ? { ...totals, election_full: true } : {}),
      principal_committees,
    };
  },
});
