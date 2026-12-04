---
name: openfec-guide
description: Investigate federal campaign funding, outside spending, and FEC legal records with openfec_* tools. Use for candidate-to-committee money trails, historical campaign comparisons, PAC investigations, or checking legal records when complete coverage and correct entity attribution matter.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.3"
---

## Scope

Use OpenFEC for federal campaign-finance research and FEC legal records. Near-real-time e-filing data is outside this server's scope; do not use an empty result to rule out a newly filed report.

## Identifiers

- Resolve a candidate's name with `openfec_search_candidates`. Carry the returned candidate ID and race geography into the investigation.
- Resolve the cycle's principal campaign committee from that candidate's `openfec_lookup_elections` search row: `candidate_pcc_id` identifies the committee and `candidate_pcc_name` names it. Page the race until the candidate is found. A race is filed under its own geography: a House at-large seat is district `00`, a presidential race is state `US`, and presidential and Senate races are district `00` (OpenFEC reads `0` as `00`); other values for those races fail as `inputs_not_applicable_to_office`.
- Use `openfec_search_committees` to resolve a PAC by name or discover a candidate's related committees. Keep each returned committee ID attached to its own records.
- For legal detail, take `no` and `document_type` from `openfec_search_legal`. `openfec_get_legal_document` accepts the plural form of that document type; do not substitute a committee ID or infer a case number from the search text.

## Gates

1. **Establish historical affiliation before attributing money.** A committee's designation is current even when a committee search is cycle-filtered. Do not use a current principal designation as proof of the principal committee for a past race; use the race's candidate row.
2. **Match reporting scope before comparing amounts.** Carry the requested cycle through financial calls and inspect `search_criteria` and coverage dates; an odd cycle is mapped to the even cycle containing it, and the `notice` says so. Candidate totals cover the full election period by default (six years for a Senate candidate, four for a presidential one), while committee totals are per two-year cycle, so `openfec_search_candidates` with `election_full: false` is the like-for-like read against a committee's cycle row. Race totals and aggregated independent expenditures can also cover a full election period; choose the period the question requires before comparing them with cycle-scoped transactions. Label unequal coverage rather than presenting it as a like-for-like comparison.
3. **Use reported totals for financial summaries.** Start with candidate or committee totals rather than treating a page of transactions as total receipts or spending. A totals lookup with no record can mean no filing for the selected cycle, not an unknown committee. A full-election candidate-totals row exists only under one of the candidate's election years, so a miss on any other year is expected: the `notice` lists the candidate's `election_years`.
4. **Preserve committee boundaries.** Candidate totals do not include every leadership PAC or joint fundraising committee associated with that candidate. Retrieve related committees' own totals and report them separately.
5. **Check the selected mode before narrowing a question.** Aggregate modes do not support every itemized filter. If the question depends on a donor, payee, date, or amount filter that only itemized mode supports, use itemized records rather than dropping the filter to obtain an aggregate. `by_size` and `by_state` without a `committee_id` or `candidate_id` return one bucket per committee and cycle across every committee on file, not a combined breakdown; scope them before reading a share or a ranking.
6. **Establish coverage before claiming completeness or absence.** Follow the response's continuation mechanism. An empty page can be an exhausted position in a nonempty result set. Restart an itemized search when changing its filters instead of reusing its cursor. Treat counts marked approximate as estimates. A candidate search with totals that carries a notice that the totals are incomplete may have read only some candidates' totals; a candidate shown without totals may still have them. A filings search without `form_type` leaves out F6 48-hour notices and F5 24/48-hour reports, so name the form before concluding a committee filed no notices.
7. **Read the legal record before characterizing its outcome.** Search results summarize documents, dispositions, and votes. Fetch detail and retrieve any relevant withheld arrays before reporting the record complete. Legal search is full-text rather than entity-linked: no name match does not establish that a committee has no cases.
8. **Do not add rows that overlap.** Leave memo entries (`memo_code` `X`) out of any sum of itemized rows: each itemizes or restates another row, and FEC leaves them out of report totals. Most notice spending appears twice, as a 24/48-hour notice (`is_notice: true`) and again on the spender's periodic report, so never add notices to report rows; `is_notice: false` returns report rows alone. A page `notice` names how many rows of each kind it mixes with other rows. Disbursement `memo_count` and `memo_total` are already excluded from `count` and `total`. In `openfec_search_filings`, never add a superseded version (`is_amended: true`, its header ending `· superseded`) to the filing that replaced it; the default returns current versions alone.

## Core chain

For a candidate money trail, resolve the candidate, then the cycle's race row, then the principal committee. Read financial totals before drilling into contribution and disbursement breakdowns. Discover related committees separately and retain their identities throughout the analysis.

For a PAC investigation, resolve the committee directly, read its totals, then examine its funding, disbursements, and independent expenditures. Use the candidate IDs on expenditure results to connect the PAC's spending to races. To see where the PAC's money went as contributions, search itemized contributions with the PAC's committee ID as `contributor_id`, which needs no recipient `committee_id`; a donor's `contributor_name` or `contributor_employer` scopes the same way, and a broad one without `committee_id` can time out upstream.

## Workflows

### Compare campaigns

Reuse the race search to identify opponents. Compare totals and coverage dates first; use contribution-size, geography, employer, and spending breakdowns to explain the differences. For a committee's trajectory, omit `cycle` and set `per_page` to 100 on `openfec_get_committee_totals` to get every cycle the committee filed on one page; a `notice` on the result names any cycles OpenFEC could not serve. Each row carries that cycle's committee type, designation, and name: a committee that changed type, such as a campaign committee converted to a PAC, returns rows from both sides of the change, so label each period by its own type before reading a trend. Compare the returned period rows rather than inferring a trend from one cycle.

### Account for outside and party spending

Use `openfec_search_expenditures` to distinguish independent spending supporting a candidate from spending opposing that candidate. Its `by_candidate` mode lists each spender's total, largest first, from periodic reports only; in the current cycle, spending a committee has reported so far only on a 24/48-hour notice is missing from it, so add the notices dated after each spender's last periodic report (itemized mode, `is_notice: true`). A default full-election `by_candidate` page can carry rows with `committee_id: null`, real spending by a spender with no committee record in the election cycle; the `notice` gives their count and total and the `election_full: false` calls, one per two-year cycle of the period, that name them, so read those before attributing the total or calling the spender unknown. Query `openfec_search_coordinated_expenditures` separately for coordinated party spending. Keep both categories distinct from the campaign's own disbursements and identify the spending committee when describing outside support.

### Investigate legal records

Search the entity's name and inspect which document types the applied filters actually cover. If attribution or absence matters, check alternate names from committee records; report the scope searched rather than claiming a complete legal history from one name query.

Fetch relevant search hits with `openfec_get_legal_document`. To continue a search, re-call it with the same filters and `from_hit` advanced by `hits_returned`; a type that returned fewer than `hits_returned` results is exhausted. When detail lists withheld arrays, retrieve the arrays needed for the conclusion and follow their returned offsets until complete. Distinguish a retrieved canonical record from its attached documents; every link in a result or record is absolute (fec.gov, or govinfo.gov for a statute), so use the returned document links when the underlying filing is needed.
