import { describe, expect, it } from 'vitest';
import { reminderLedgerAction } from '../src/platform/reminderLedger';

const NOW = 1_000_000;

describe('reminder ledger reconciliation', () => {
  it('keeps an unchanged future reminder', () => {
    expect(reminderLedgerAction(NOW + 60_000, NOW + 60_000, NOW)).toBe('keep');
  });

  it('drops a reminder that already fired instead of canceling its notification', () => {
    expect(reminderLedgerAction(NOW - 1, undefined, NOW)).toBe('drop');
    expect(reminderLedgerAction(NOW - 1, NOW + 60_000, NOW)).toBe('drop');
    expect(reminderLedgerAction(NOW, undefined, NOW)).toBe('drop');
  });

  it('cancels a future reminder whose task was deleted', () => {
    expect(reminderLedgerAction(NOW + 60_000, undefined, NOW)).toBe('cancel');
  });

  it('cancels a future reminder that was moved to another time', () => {
    expect(reminderLedgerAction(NOW + 60_000, NOW + 120_000, NOW)).toBe(
      'cancel',
    );
  });
});
