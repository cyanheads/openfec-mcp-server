#!/usr/bin/env node
/**
 * @fileoverview openfec-mcp-server entry point.
 * Registers all tools, resources, and prompts, then starts the server.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';
import { allPromptDefinitions } from './mcp-server/prompts/definitions/index.js';
import { allResourceDefinitions } from './mcp-server/resources/definitions/index.js';
import { allToolDefinitions } from './mcp-server/tools/definitions/index.js';
import { initOpenFecService } from './services/openfec/openfec-service.js';

await createApp({
  name: 'openfec-mcp-server',
  title: 'openfec-mcp-server',
  tools: allToolDefinitions,
  resources: allResourceDefinitions,
  prompts: allPromptDefinitions,
  skills: 'skills',
  instructions:
    'Use the openfec_* tools for US federal campaign finance data: candidates, committees, contributions (Schedule A), disbursements (Schedule B), independent expenditures (Schedule E), filings, elections, calendar, and legal documents. Candidate IDs use H/S/P prefixes (House/Senate/President); committee IDs use C. Cycles are even-year integers covering the prior 2 years (2024 = Jan 2023 – Dec 2024); an odd year maps to the even cycle that contains it, and the response says so. Itemized disbursements scope to committee_id, not candidate_id; itemized contributions scope to the recipient committee_id or a donor (contributor_id, contributor_name, or contributor_employer), never candidate_id, and take source "efile" for recent unprocessed receipts from the last ~4 months. Committee filings in openfec_search_filings also scope to committee_id alone — candidate_id matches only filings filed under the candidate ID itself (Form 2 statements and occasional F99/FRQ notices). In content[], a backslash before punctuation or a line break, and a numeric reference such as &#32; or &#10;, are Markdown encoding; structuredContent carries every string as written.',
  landing: {
    // Public hosted catalog — serve full tool/resource/prompt inventory without auth
    requireAuth: false,
  },
  // Every tool and resource is a one-shot read of the public OpenFEC API — nothing
  // here asks the caller for input mid-handler, so there is no per-session state
  // worth holding. MCP_SESSION_MODE still wins when it carries a value.
  sessionMode: 'stateless',
  // The discovery surface only changes when this server is redeployed, so a
  // 2026-07-28 client may hold it for an hour. `resources/read` is left unset
  // (no caching): every resource proxies live FEC data.
  cacheHints: {
    'tools/list': { ttlMs: 3_600_000, cacheScope: 'public' },
    'prompts/list': { ttlMs: 3_600_000, cacheScope: 'public' },
    'resources/list': { ttlMs: 3_600_000, cacheScope: 'public' },
    'resources/templates/list': { ttlMs: 3_600_000, cacheScope: 'public' },
    'server/discover': { ttlMs: 3_600_000, cacheScope: 'public' },
  },
  // Sends nothing unless the user opts in with MCP_USAGE_REPORTING=true.
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
  setup() {
    initOpenFecService();
  },
});
