/**
 * @fileoverview A 2xx body cut off partway through, through the real fetch
 * path and retry loop. A loopback server on 127.0.0.1 sends the headers and
 * part of the body, then closes the socket or holds it open; the framework's
 * `fetchWithTimeout` classifies the failed body read, and the service's
 * request ladder decides whether to retry it inside the read's one budget.
 * @module tests/services/openfec/openfec-service-body-read.test
 */

import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Two retries, and a request timeout well past every backoff, so only the cut decides an attempt. */
const config = vi.hoisted(() => ({
  fecApiKey: 'TEST_KEY',
  fecBaseUrl: '',
  fecMaxRetries: 2,
  fecRequestTimeout: 30_000,
}));

vi.mock('@/config/server-config.js', () => ({ getServerConfig: () => config }));

import { type CursorQuery, OpenFecService } from '@/services/openfec/openfec-service.js';

const QUERY: CursorQuery = { scope: 'openfec_search_contributions', args: {} };

/** A one-row keyset page as OpenFEC sends it, its 19-digit link_id a bare number. */
const PAGE =
  '{"api_version":"1.0","pagination":{"count":1,"per_page":20,"last_indexes":null},"results":[{"link_id":4101520261612466335,"sub_id":"4110920261646177593"}]}';

/**
 * How the server answers one request: the whole page, or the headers and the
 * first 40 bytes of it, after which the socket is destroyed (`cut`) or held
 * open with nothing more sent (`stall`).
 */
type Answer = 'cut' | 'stall' | 'whole';

let server: Server;
/** The answer to each request in turn, the last repeating. */
let answers: Answer[];
let requests: number;
/** Settles when `withRetry` next starts a backoff, which it announces in a `Retry …` debug line. */
let backoff: PromiseWithResolvers<void>;

function respond(res: ServerResponse, answer: Answer): void {
  res.writeHead(200, {
    'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(PAGE)),
  });
  if (answer === 'whole') {
    res.end(PAGE);
    return;
  }
  res.write(PAGE.slice(0, 40), () => {
    if (answer === 'cut') res.socket?.destroy();
  });
}

beforeEach(async () => {
  answers = ['whole'];
  requests = 0;
  server = createServer((_req, res) => {
    const answer = answers[Math.min(requests, answers.length - 1)] as Answer;
    requests++;
    respond(res, answer);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  config.fecBaseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  backoff = Promise.withResolvers();
  vi.spyOn(logger, 'debug').mockImplementation((message) => {
    if (message.startsWith('Retry ')) backoff.resolve();
  });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/**
 * Settle `read` under fake timers. The I/O runs in real time; fake time moves
 * only while `withRetry` sleeps a backoff (at most 1.25 s, then 2.5 s), so a
 * retry needs no real wait and the 30 s request timeout and 50 s call budget
 * never fire.
 */
async function settle<T>(read: Promise<T>): Promise<{ value: T } | { error: unknown }> {
  const outcome = read.then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  for (;;) {
    const next = await Promise.race([outcome, backoff.promise.then(() => 'backoff' as const)]);
    if (next !== 'backoff') return next;
    backoff = Promise.withResolvers();
    await vi.advanceTimersByTimeAsync(2_500);
  }
}

/** The rejection `outcome` carries, which must be an `McpError`. */
function rejection(outcome: { value: unknown } | { error: unknown }): McpError {
  if (!('error' in outcome)) throw new Error('expected the read to reject');
  expect(outcome.error).toBeInstanceOf(McpError);
  return outcome.error as McpError;
}

describe('a 2xx body cut off partway through', () => {
  it('is retried, and ends in the upstream error once every configured attempt is cut', async () => {
    answers = ['cut'];

    const outcome = await settle(
      new OpenFecService().searchContributions({}, QUERY, createMockContext()),
    );

    const err = rejection(outcome);
    expect(requests).toBe(3);
    expect(err.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
    expect(err.message).toContain('Network error');
    expect(err.data).toMatchObject({ retryAttempts: 3 });
  });

  it('is retried, and returns the page a later attempt reads whole', async () => {
    answers = ['cut', 'whole'];

    const outcome = await settle(
      new OpenFecService().searchContributions({}, QUERY, createMockContext()),
    );

    if (!('value' in outcome)) throw outcome.error;
    expect(requests).toBe(2);
    expect(outcome.value.results).toEqual([
      { link_id: '4101520261612466335', sub_id: '4110920261646177593' },
    ]);
  });

  it('is not retried when the caller cancels during the body read', async () => {
    answers = ['stall'];
    const reading = Promise.withResolvers<void>();
    const readText = Response.prototype.text;
    vi.spyOn(Response.prototype, 'text').mockImplementation(function (this: Response) {
      reading.resolve();
      return readText.call(this);
    });
    const controller = new AbortController();

    const read = new OpenFecService().searchContributions(
      {},
      QUERY,
      createMockContext({ signal: controller.signal }),
    );
    await reading.promise;
    controller.abort();
    const outcome = await settle(read);

    expect(rejection(outcome).code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(requests).toBe(1);
  });
});
