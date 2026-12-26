import { Prisma } from '@prisma/client';
import { LedgerService } from './ledger.service';

describe('LedgerService balances', () => {
  const rows = [
    { id: 'cash', code: 'GL-003', currentBalance: new Prisma.Decimal(0) },
    { id: 'fees', code: 'GL-004', currentBalance: new Prisma.Decimal(0) },
  ];
  const prisma = {
    ledger: { findMany: jest.fn(async () => rows), findUnique: jest.fn(async () => rows[0]) },
    ledgerEntry: {
      groupBy: jest.fn(async () => [
        { ledgerId: 'cash', entryType: 'CREDIT', _sum: { amount: new Prisma.Decimal('150.50') } },
        { ledgerId: 'cash', entryType: 'DEBIT', _sum: { amount: new Prisma.Decimal('50.25') } },
      ]),
      findFirst: jest.fn(async () => null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => data),
    },
  };
  const service = new LedgerService(prisma as never);

  it('adds up the entries, credits minus debits', async () => {
    const ledgers = await service.findAll();
    expect(ledgers.map((row) => row.currentBalance.toFixed(2))).toEqual(['100.25', '0.00']);
  });

  it('records an entry without writing to the ledger row', async () => {
    // The mock has no ledger.update, so any attempt to write the balance would throw.
    await expect(service.createEntry({ ledgerId: 'cash', entryType: 'CREDIT', amount: 10, category: 'SETTLEMENT' })).resolves.toMatchObject({ ledgerId: 'cash' });
  });
});
