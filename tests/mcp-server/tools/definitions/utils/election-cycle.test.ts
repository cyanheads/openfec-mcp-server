/**
 * @fileoverview Tests for the shared election-cycle helpers.
 * @module tests/mcp-server/tools/definitions/utils/election-cycle.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentCycle,
  electionPeriodCycles,
  officeOf,
  toEvenCycle,
  toEvenCycleText,
} from '@/mcp-server/tools/definitions/utils/election-cycle.js';

describe('currentCycle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['2025-03-01T12:00:00Z', 2026],
    ['2026-11-30T12:00:00Z', 2026],
  ])('returns the even cycle containing %s', (now, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    expect(currentCycle()).toBe(expected);
  });
});

describe('toEvenCycle', () => {
  it('maps an odd year to the even cycle that contains it, with the disclosing sentence', () => {
    expect(toEvenCycle(2023)).toStrictEqual({
      cycle: 2024,
      notice:
        'Cycle 2023 maps to 2024: FEC cycles are named for their even closing year, and 2024 covers January 2023 – December 2024.',
    });
  });

  it('maps the current odd year forward', () => {
    expect(toEvenCycle(2025)).toStrictEqual({
      cycle: 2026,
      notice:
        'Cycle 2025 maps to 2026: FEC cycles are named for their even closing year, and 2026 covers January 2025 – December 2026.',
    });
  });

  it.each([
    ['an even year', 2024],
    ['a non-integer', 2024.5],
    ['an absent value', undefined],
  ])('passes %s through with no notice', (_label, cycle) => {
    expect(toEvenCycle(cycle)).toStrictEqual({ cycle });
  });
});

describe('toEvenCycleText', () => {
  it('maps a plain odd year to its even cycle as text, with the disclosing sentence', () => {
    expect(toEvenCycleText('2023')).toStrictEqual({
      cycle: '2024',
      notice:
        'Cycle 2023 maps to 2024: FEC cycles are named for their even closing year, and 2024 covers January 2023 – December 2024.',
    });
  });

  it.each([
    ['an even year', '2024'],
    ['a value that is not a plain year', '2023a'],
    ['a signed value', '-2023'],
    ['a decimal', '2023.5'],
    ['an empty string', ''],
    ['an absent value', undefined],
  ])('passes %s through as written with no notice', (_label, cycle) => {
    expect(toEvenCycleText(cycle)).toStrictEqual({ cycle });
  });
});

describe('officeOf', () => {
  it.each([
    ['S8GA00180', 'S'],
    ['P80001571', 'P'],
    ['H2NY17162', 'H'],
    ['h2ny17162', 'H'],
    ['S', 'S'],
    ['p', 'P'],
  ])('reads %s as office %s', (value, office) => {
    expect(officeOf(value)).toBe(office);
  });

  it.each([['C00703975'], ['X1234567'], [''], ['senate']])(
    'establishes no office from %j',
    (value) => {
      expect(officeOf(value)).toBeUndefined();
    },
  );
});

describe('electionPeriodCycles', () => {
  it.each([
    ['S', 2026, [2022, 2024, 2026]],
    ['P', 2024, [2022, 2024]],
    ['H', 2024, [2024]],
    ['S', 2020, [2016, 2018, 2020]],
  ] as const)('lists the %s period closing in %i oldest first', (office, year, cycles) => {
    expect(electionPeriodCycles(office, year)).toStrictEqual(cycles);
  });
});
