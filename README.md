<div align="center">
  <h1>@cyanheads/openfec-mcp-server</h1>
  <p><b>Access FEC campaign finance data on candidates, money trails, and election filings via MCP. STDIO or Streamable HTTP.</b>
  <div>12 Tools • 5 FEC Resource Templates • 2 Prompts • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.12.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/openfec-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/openfec-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/openfec-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-^1.4.4-f9f1e1.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/openfec-mcp-server/releases/latest/download/openfec-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22openfec-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fopenfec-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://openfec.caseyjhand.com/mcp](https://openfec.caseyjhand.com/mcp)

</div>

---

## Overview

US federal campaign finance data from the FEC's OpenFEC API. Search candidates, committees, and filings, trace contributions (Schedule A), disbursements (Schedule B), and independent and coordinated party expenditures (Schedules E/F), and look up election races, legal documents, and filing deadlines.

### Tools

| Tool | Description |
|:---|:---|
| `openfec_search_candidates` | Find federal candidates by name, state, office, party, or cycle; fetch one by FEC ID with financial totals |
| `openfec_search_committees` | Find political committees by name, type, candidate affiliation, or state; fetch one by FEC ID |
| `openfec_get_committee_totals` | Pre-aggregated financial totals for one committee by cycle, or ranked across committees of one entity type |
| `openfec_search_contributions` | Itemized contributions (Schedule A) by recipient committee or by donor — processed or recent unprocessed e-filed receipts (`source: "efile"`) — or aggregates by size, state, employer, or occupation |
| `openfec_search_disbursements` | Itemized committee spending (Schedule B), or aggregates by purpose or recipient |
| `openfec_search_expenditures` | Independent expenditures (Schedule E) supporting or opposing candidates, itemized or totaled per candidate |
| `openfec_search_coordinated_expenditures` | Coordinated party expenditures (Schedule F) made on behalf of a candidate |
| `openfec_search_filings` | FEC filings and reports by committee, form type, or date range (`candidate_id` matches filings under the candidate's own ID only) |
| `openfec_lookup_elections` | Candidates in a federal race with their fundraising totals, every race covering a ZIP code, or an aggregate race summary |
| `openfec_search_legal` | Advisory opinions, enforcement cases, alternative dispute resolutions, administrative fines, and statutes |
| `openfec_get_legal_document` | One legal document in full, including the arrays search trims away, paged by entry when too large for one response |
| `openfec_lookup_calendar` | FEC calendar events, filing deadlines, and election dates |

### Resources

| Resource | Description |
|:---|:---|
| `openfec://candidate/{candidate_id}` | Candidate profile with the latest election's full-period financial totals and principal committees |
| `openfec://committee/{committee_id}` | Committee profile with type, designation, and financial summary |
| `openfec://election/{cycle}/{office}` | Presidential race with candidate financial totals |
| `openfec://election/{cycle}/{office}/{state}` | Senate race, or at-large House race (district `00`) with candidate financial totals |
| `openfec://election/{cycle}/{office}/{state}/{district}` | House district race with candidate financial totals |

The same data is reachable through `openfec_search_candidates`, `openfec_search_committees`, and `openfec_lookup_elections` for tool-only clients.

The [openfec-guide](./skills/openfec-guide/SKILL.md) skill covers campaign-finance investigations, historical committee attribution, and coverage checks. MCP clients can read it at `skill://openfec-guide/SKILL.md`.

### Prompts

| Prompt | Description |
|:---|:---|
| `openfec_money_trail` | Trace the money around a candidate: direct fundraising, PAC support, independent expenditures, and party spending |
| `openfec_campaign_analysis` | Structured analysis of a candidate's financial position |

## Capability reference

### `openfec_search_candidates` <sub>tool</sub>

- `query` name search filtered by state, district, office, party, cycle, election_year, incumbent_challenge, candidate_status, and has_raised_funds, up to 100 per page; or a `candidate_id` lookup (H/S/P + eight letters or digits) returning one full record
- `include_totals` (default on for an ID lookup) adds `totals` rows: every totals row of the page's candidates is read, and when the 50-second call budget runs out first, the candidates read come back whole with a `notice` that a candidate shown without totals may still have them on file
- `election_full` (default true, echoed in `search_criteria`) picks the period of those rows: one per election covering its full period (six years for a Senate candidate, four for a presidential one, two for a House one), or with `false` one per two-year cycle. Each row's header names its period and coverage dates. Under the default a row exists only for one of the candidate's election years, so a requested candidate with none gets a `notice` listing its `election_years`
- `state` and `party` wider than any code OpenFEC files fail as `invalid_state_code` / `invalid_party_code`; a leading `-` excludes the code after it (`-GA`, `-DEM`)
- Typed errors: `candidate_not_found`, `inputs_not_applicable_to_id_lookup`, `election_full_without_totals`

---

### `openfec_search_committees` <sub>tool</sub>

- `query` name search filtered by candidate_id, state, party, committee_type, designation, cycle, and treasurer_name, up to 100 per page; or a `committee_id` lookup (`C` + eight digits). An unknown `committee_type` or `designation` fails with OpenFEC's own list of valid values
- Typed errors: `committee_not_found`, `inputs_not_applicable_to_id_lookup`

---

### `openfec_get_committee_totals` <sub>tool</sub>

- `mode: "single"` (default) takes a `committee_id` and returns one row per two-year cycle — with `cycle` omitted, every cycle it filed, across changes of committee type; `mode: "by_entity_type"` ranks every committee of one `entity_type` (`presidential`, `pac`, `party`, `pac-party`, `house-senate`, `ie-only`), filterable by state, type, designation, organization type, and receipts/disbursements bounds; up to 100 per page. `committee_type` and `committee_designation` take any case; a code outside OpenFEC's sets fails as `invalid_committee_type` / `invalid_committee_designation`
- Rows carry receipts, disbursements, cash on hand, debts, and the itemized/unitemized split; the output `mode` says whether rows are cycles or committees
- Typed errors: `committee_id_required_for_single_mode`, `entity_type_required_for_group_mode`, `inputs_not_applicable_to_mode`, `committee_totals_not_found`

---

### `openfec_search_contributions` <sub>tool</sub>

- `itemized` (default) needs a scope: the recipient `committee_id` or a donor (`contributor_id`, `contributor_name`, or `contributor_employer`), combinable. It also filters by occupation, city, state, ZIP, date and amount ranges, and `is_individual`, up to 100 rows per page. `by_size` / `by_state` take a `committee_id` or `candidate_id`, `by_employer` / `by_occupation` a `committee_id`
- Optional `source: "efile"` (itemized mode only; defaults to `"processed"`, rejected in aggregate modes) reads raw e-filed Schedule A receipts from `/schedules/schedule_a/efile/` (~4-month window by load date) before FEC processing catches up. Scoped by `committee_id`, `contributor_name`, or `contributor_employer` (prefer `committee_id` and amount bounds when sorting by amount — donor-only scans and unbounded amount sorts often hit upstream 504 timeouts), page-based via `page`/`pagination`, rejects processed-only inputs (`candidate_id`, `contributor_id`, `contributor_zip`, `is_individual`, `cycle`, `cursor`) and `contributor_state: "other"`, and keeps `filing` metadata on rows so callers can check `filing.is_amended` / `filing.most_recent` where amended reports appear alongside superseded filings under a new `file_number`
- A donor-scoped page spans recipients: each recipient's record is in `committees`, keyed by `committee_id`, and a donor that is itself a committee is in `contributor_committees`. A broad `contributor_name` or `contributor_employer` without `committee_id` can time out upstream
- The output `mode` becomes `by_size_candidate` or `by_state_candidate` when scoped by candidate, a different row shape whose totals cover the full election period ending in `cycle` (`election_full` is echoed). `by_size` rows carry `size_range` (bucket 0, `$200 and under (includes unitemized)`, has a null `count`); `by_size` and `by_state` with neither ID return one bucket per committee and cycle, and the `notice` says so. Processed itemized responses carry `next_cursor`, `count`, and `count_is_approximate`; e-file itemized and aggregate responses carry `pagination`
- Memo entries (`memo_code` `X`) are labelled in the row header and counted in the page `notice`; leave them out of any sum
- Typed errors: `itemized_requires_scope`, `aggregate_requires_committee_id`, `itemized_only_filters_in_aggregate_mode`, `inputs_not_applicable_to_mode`

---

### `openfec_search_disbursements` <sub>tool</sub>

- `committee_id` required in every mode: `itemized` (default; recipient name, state, city, and committee ID, description, purpose category, date and amount ranges, up to 100 rows per page), `by_purpose`, `by_recipient`, `by_recipient_id`. A `by_purpose` row's `purpose` passes straight in as `disbursement_purpose_category`, which takes one of twelve values in any case
- Itemized responses carry `next_cursor`, `count`, and `count_is_approximate`; aggregate modes page by number. A payee that is itself a committee is in `recipient_committees`, keyed by `recipient_committee_id`, once per page and in full. Memo entries (`memo_code` `X`) are labelled and counted in the page `notice`; an aggregate row's `memo_count` and `memo_total` are already excluded from its `count` and `total`

---

### `openfec_search_expenditures` <sub>tool</sub>

- `itemized` (default) filters by committee, candidate, `support_oppose`, payee, targeted office/state/district, party, `is_notice`, dates, and amounts; `most_recent` defaults to true; up to 100 rows per page. `is_notice` omitted returns 24/48-hour notices and report rows together, which overlap; `false` returns report rows, `true` notices only. Spenders are in `committees`, keyed by `committee_id`, unless `committee_id` scopes the page
- Notice rows and memo entries (`memo_code` `X`) are labelled in the row header, and a page that mixes either with other rows says how many in its `notice`; never add notices to report rows or memo entries to anything
- `by_candidate` totals, largest first, need a `candidate_id` or a full race scope (`candidate_office=P` alone, `S` plus `candidate_office_state`, `H` plus state and `candidate_office_district`), or fail as `by_candidate_requires_scope`. They come from periodic reports only, so in the current cycle the `notice` says spending reported so far only on a 24/48-hour notice is missing and names the itemized `is_notice: true` call that lists it, telling a caller who passed `page` or `election_full` to drop them, since itemized mode rejects both
- With `election_full` true, a row for a spender with no committee record in the election cycle carries `committee_id: null` and a `· spender not named by OpenFEC` header marker; the `notice` gives the count and summed total and names the `election_full: false` calls, one per two-year cycle of the period, that name them

---

### `openfec_search_coordinated_expenditures` <sub>tool</sub>

- Scope by spending party `committee_id`, benefiting `candidate_id`, `cycle`, payee, dates, and amounts; unscoped queries span all years
- Page-based, up to 100 rows per page; rows carry `subordinate_committee_id`, the committee the spending is attributed to. Spenders are in `committees`, keyed by `committee_id`, unless `committee_id` scopes the page. Memo entries (`memo_code` `X`) are labelled and counted in the page `notice`

---

### `openfec_search_filings` <sub>tool</sub>

- Filters: committee_id, candidate_id, filer_name, form_type (F3, F3P, F3X, F24, F1, F2, F5, F6; one per call, a leading `-` excludes one, a list fails as `invalid_form_type`), report_type, report_year, cycle, is_amended, most_recent, and receipt date range; up to 100 rows per page. `candidate_id` matches only filings filed under the candidate's own ID (Form 2 statements and occasional candidate-level F99/FRQ notices), never committee reports — resolve the committee with `openfec_search_committees` and pass `committee_id` alone (combining both IDs matches nothing, and the `notice` says why; explicit `form_type: "F2"` suppresses the redirect notice)
- Version default: `is_amended: false` for F5 and F6, OpenFEC's `most_recent: true` otherwise, shown in `search_criteria`. `most_recent: true` can still return superseded rows (`is_amended: true`, headed `· superseded`), which stay out of sums. A search without `form_type` leaves out F6 notices and F5 24/48-hour reports. `is_amended: true` lists superseded versions, and a superseded row's header ends `· superseded by N` or `· superseded`
- Rows carry form and report type, financial totals, `amendment_indicator`, `pdf_url`, and `sub_id`, the filing identifier itemized rows carry as `link_id`

---

### `openfec_lookup_elections` <sub>tool</sub>

- `cycle` is required, and an odd year maps to the even cycle that contains it, with a `notice` saying so. `office` (`H`, `S`, `P`) is required except in a ZIP search; Senate also needs `state` and House `state` plus `district` (`00` for an at-large seat such as WY or AK), unless a `zip` scopes a search. OpenFEC files presidential races under state `US` and presidential and Senate races under district `00`: omit those inputs or pass those values
- `mode: "search"` (default) returns the race's candidates with totals and `candidate_pcc_id` / `candidate_pcc_name`, that cycle's principal campaign committee; with a `zip` it returns race locators (office, state, district, cycle), each headed with its race (`GA-05 House 2026`), to pass back as `office`, `state`, and `district`. A ZIP search without `office` lists every race covering the ZIP, the presidential race included in a presidential cycle. `mode: "summary"` returns one aggregate race row
- Typed errors: `missing_office`, `missing_state_for_office`, `missing_district_for_house`, `inputs_not_applicable_to_office`, `summary_does_not_support_zip`, `inputs_not_applicable_to_mode`

---

### `openfec_search_legal` <sub>tool</sub>

- `type` (`advisory_opinions`, `murs`, `adrs`, `admin_fines`, `statutes`), query, ao_number, case_number, respondent, citations, penalty bounds, or dates; at least one is required (`missing_filter`), and a date bound needs `type` plus a `date_kind` that type records
- Citations, penalty bounds, respondent, ao_number, and case_number each filter only some types; one sent with a `type` it doesn't filter fails as `filter_not_valid_for_type`, and with `type` omitted the search returns only the types they all apply to, with a total over those types. On MURs and ADRs a citation can't be combined with case_number, respondent, a penalty bound, or an open/close date bound, which upstream would ignore; the two citation fields together match either one
- Citations take the form upstream parses — `52 U.S.C. 30104` or `11 CFR 110.1` (`USC`, `C.F.R.`, `§`, and suffixes like `30104(g)` are fine); a bare `30106` or `110.1` fails as `invalid_citation` instead of silently returning unfiltered results. One citation per field: upstream applies only the first citation in a value, so `52 U.S.C. 30104, 52 U.S.C. 30118` fails the same way
- Offset paging via `from_hit` / `hits_returned`, up to 200 per type within a 10,000-result window; a page carries every result upstream returns, and the next page starts at `from_hit + hits_returned`, with the same filters (a type that returned fewer is exhausted)
- Results are trimmed: `documents` becomes `document_count` and `document_categories`, `dispositions` becomes `disposition_count` and `disposition_categories`, highlights stop at 3 with their `<em>` match markup removed and render one per line, and `commission_votes` shrink to a date and a 200-character action; `openfec_get_legal_document` returns the full record
- Each result's `url` is the absolute link to its record page (fec.gov; govinfo.gov for statutes); an advisory opinion's page is built from its number

---

### `openfec_get_legal_document` <sub>tool</sub>

- `doc_type` is the plural of a search result's `document_type` (`mur` → `murs`); `no` is that result's `no` field
- Returns the untrimmed record, including `documents`, `commission_votes`, and `dispositions`; fails as `legal_document_not_found`. Every link — the record page, each `documents[].url`, each citation `url` — is absolute and renders as a Markdown link
- A record over 100,000 bytes returns its scalar fields, the arrays that fit (smallest first), and `withheld` — each held-back array with its entry count and size; re-call with `array` and `offset` for that array's entries while they fit, plus `next_offset`. An array the record lacks fails as `array_not_in_record`

---

### `openfec_lookup_calendar` <sub>tool</sub>

- `events` (default; `category`, one of 18 codes, and `description`), `filing_deadlines` (`report_type`, `report_year`), or `election_dates` (`state`, `office`, `district`, `election_year`); `min_date` / `max_date` apply in every mode, up to 100 per page; `state` takes any case
- A numbered `district` filter never matches an at-large race, and one that is not a number fails as `invalid_district`; pair it with `state`

---

### `openfec://candidate/{candidate_id}` <sub>resource</sub>

- Candidate record merged with its financial totals and `principal_committees` (current designation `P`, not scoped to a cycle). The totals are the latest election's, covering its full period between `coverage_start_date` and `coverage_end_date`, and `election_full: true` marks them; `openfec_search_candidates` with `election_full: false` reads one two-year cycle
- `candidate_id` comes from `openfec_search_candidates`; fails as `candidate_not_found`

---

### `openfec://committee/{committee_id}` <sub>resource</sub>

- Committee record merged with its financial totals, which are absent for a committee that files no Form 3/3X/3P
- `committee_id` comes from `openfec_search_committees`; fails as `committee_not_found`

---

### `openfec://election/{cycle}/{office}` <sub>resource</sub>

- Presidential races (`office` `P`), with totals for the full election period
- An odd `{cycle}` maps to the even cycle that contains it: the echoed `cycle` is the mapped one, and `cycle_notice` carries the sentence
- First page only: a longer race carries `truncation_notice` pointing to `openfec_lookup_elections`, and an empty one `empty_result_notice`

---

### `openfec://election/{cycle}/{office}/{state}` <sub>resource</sub>

- Senate races, or the at-large House race of a state or territory with one seat (`office` `S` or `H`); an `H` race is read as district `00`, so `openfec://election/2026/H/WY` returns Wyoming's House race
- Same first-page limit and notices as the presidential template

---

### `openfec://election/{cycle}/{office}/{state}/{district}` <sub>resource</sub>

- House district races (`office` `H`)
- Same first-page limit and notices as the presidential template

---

### `openfec_money_trail` <sub>prompt</sub>

- Arguments: `candidate_name` or `candidate_id` (one required), optional `cycle`
- Seven steps: identify the candidate, resolve the cycle's principal committee via `candidate_pcc_id`, then direct fundraising, independent expenditures, coordinated party spending, disbursements, and a synthesis

---

### `openfec_campaign_analysis` <sub>prompt</sub>

- Arguments: `candidate_name` or `candidate_id` (one required), optional `cycle`
- Seven steps: candidate overview, principal committee and per-cycle trajectory, fundraising mix, burn rate, competitive position, outside money, and an assessment

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

OpenFEC-specific:

- Type-safe client for the [OpenFEC REST API](https://api.open.fec.gov/developers/) with retry and a configurable timeout; error messages have the API key stripped and HTTP failures carry recovery hints
- Cycles are even years covering two calendar years (2024 = Jan 2023 – Dec 2024); an odd year maps to the even cycle that contains it, and the response says so in its `notice`. Itemized Schedule A/B/E default to the current cycle when `cycle` is omitted, and `election_full` (default true) widens a race or candidate total to the full election period (4yr president, 6yr senate, 2yr house)
- Itemized disbursements and committee filings in `openfec_search_filings` scope to a `committee_id`, not a `candidate_id`; itemized contributions scope to the recipient `committee_id` or a donor (`contributor_id`, `contributor_name`, or `contributor_employer`), never a `candidate_id`. Committee `designation` and `principal_committees` reflect current designation only, so for a cycle's principal committee read `candidate_pcc_id` from `openfec_lookup_elections`
- Processed itemized Schedule A/B/E page with an opaque `next_cursor`, valid only for an otherwise-identical call; Schedule A `source: "efile"` and other tools page by number, and legal search by offset

Agent-friendly output:

- Effective-query echo: every tool response carries `search_criteria` with the post-default filters, and an empty result carries a `notice` on how to broaden it
- The page is the size you ask for: every search tool sends `per_page` (or `hits_returned`) upstream as given and returns every row it gets. Weight is shaped per row instead: null and empty fields are dropped, and every committee record a page references appears once per page — the committee itself, or one of three maps — in full on both surfaces. A large legal document pages its arrays by `offset` once it passes 100,000 bytes per surface
- Rows that must not be summed are labelled, not dropped: memo entries and 24/48-hour notices carry a marker in their `content[]` header, and a page that mixes either with other rows counts them in its `notice`. Superseded filing versions end their header `· superseded`
- `content[]` is Markdown-encoded so a CommonMark parse reads each upstream string back as `structuredContent` carries it: a backslash before punctuation or a line break, or a numeric reference such as `&#32;` or `&#10;`, is encoding, not part of the value. Itemized `link_id` is a string holding the exact digits, the `sub_id` of the row's filing in `openfec_search_filings`
- Every call is held to a 50-second budget across its retries, so it settles before an MCP client's 60-second timeout; when the budget expires the response reports the last failure OpenFEC returned (a rate limit's wait, a gateway error), else a `Timeout`. OpenFEC's own `Query timed out` 504 is attempted once
- Typed contracts: multi-mode tools echo the resolved `mode` and reject a filter the mode can't apply (`itemized_only_filters_in_aggregate_mode`, `inputs_not_applicable_to_mode`) instead of dropping it; every failure carries a typed `reason` and `recovery` text (a 400, 404, or 422 ends with OpenFEC's own reason, naming the parameter it rejected), state, party, and committee codes OpenFEC never files fail before the request (`invalid_state_code`, `invalid_party_code`, `invalid_committee_type`, `invalid_committee_designation`), and estimated totals are flagged `count_is_approximate`

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http openfec-mcp-server https://openfec.caseyjhand.com/mcp
```

Or run it locally:

```sh
claude mcp add openfec-mcp-server -- npx -y @cyanheads/openfec-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "openfec-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/openfec-mcp-server"]
    }
  }
}
```

An optional [OpenFEC API key](https://api.data.gov/signup/) in `FEC_API_KEY` replaces the default `DEMO_KEY`, a small daily allowance shared by every caller on the same IP, with OpenFEC's published 1,000 requests per hour (`-e FEC_API_KEY=your-key`, or an `env` entry). For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `FEC_API_KEY` | OpenFEC API key from [api.data.gov](https://api.data.gov/signup/). `DEMO_KEY` is a small daily allowance shared per IP; OpenFEC publishes 1,000 requests/hour for your own key. | `DEMO_KEY` |
| `FEC_BASE_URL` | OpenFEC API base URL. | `https://api.open.fec.gov/v1` |
| `FEC_MAX_RETRIES` | Retry attempts for failed API requests. | `3` |
| `FEC_REQUEST_TIMEOUT` | Per-request timeout, in ms. Each call is also capped at 50 s across its attempts. | `30000` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. Overrides the `stateless` mode the server declares. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). A relative path resolves against the application root, which for an installed server is the server package's own directory. | `<app-root>/logs` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1`. | `in-memory` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

- **Clone and install:**

  ```sh
  git clone https://github.com/cyanheads/openfec-mcp-server.git
  cd openfec-mcp-server && bun install
  cp .env.example .env   # set FEC_API_KEY as needed
  ```

- **Build and run:**

  ```sh
  bun run rebuild
  bun run start:stdio   # or start:http
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck      # Lint, format, typecheck, security audit
  bun run test          # Vitest test suite
  bun run lint:mcp      # Validate MCP definitions against spec
  ```

### Docker

```sh
docker build -t openfec-mcp-server .
docker run --rm -e FEC_API_KEY=your-key -p 3010:3010 openfec-mcp-server
```

The Dockerfile defaults to HTTP transport, stateless session mode, and logs to `/var/log/openfec-mcp-server`. OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point — registers tools/resources/prompts and inits the OpenFEC service. |
| `src/config` | Server-specific environment variable parsing and validation with Zod. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`), with shared validators and formatters in `definitions/utils/`. |
| `src/mcp-server/resources` | Resource definitions (`*.resource.ts`). Candidate, committee, and three election-race templates. |
| `src/mcp-server/prompts` | Prompt definitions (`*.prompt.ts`). Money trail and campaign analysis. |
| `src/services/openfec` | OpenFEC API client and domain types. |
| `tests/` | Unit and integration tests, mirroring the `src/` structure. |
| `scripts/` | Build, clean, devcheck, tree, changelog, and lint scripts. |
| `skills/` | Agent guide to campaign-finance workflows, identifiers, and coverage limits; also served over MCP. |
| `docs/` | Design notes and the OpenFEC OpenAPI spec. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for logging, `ctx.state` for storage
- Register new tools and resources in the barrels at `src/mcp-server/*/definitions/index.ts`
- Wrap the OpenFEC API: validate raw → normalize to domain type → return the output schema; never fabricate fields the upstream response omitted

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.
