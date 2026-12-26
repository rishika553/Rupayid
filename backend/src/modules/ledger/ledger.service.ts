import { Injectable } from '@nestjs/common';
import type { Ledger } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import * as crypto from 'crypto';

@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.withBalances(await this.prisma.ledger.findMany({ orderBy: { code: 'asc' } }));
  }

  async findById(id: string) {
    const ledger = await this.prisma.ledger.findUnique({ where: { id } });
    if (!ledger) throw new Error('Ledger not found');
    return (await this.withBalances([ledger]))[0];
  }

  /** Balances come from the append-only entries; a database trigger blocks writing them to the ledger row. */
  private async withBalances(ledgers: Ledger[]): Promise<Ledger[]> {
    const totals = await this.prisma.ledgerEntry.groupBy({
      by: ['ledgerId', 'entryType'],
      where: { ledgerId: { in: ledgers.map((row) => row.id) } },
      _sum: { amount: true },
    });
    return ledgers.map((ledger) => ({
      ...ledger,
      currentBalance: totals
        .filter((row) => row.ledgerId === ledger.id)
        .reduce(
          (sum, row) => (row.entryType === 'CREDIT' ? sum.plus(row._sum.amount ?? 0) : sum.minus(row._sum.amount ?? 0)),
          ledger.currentBalance,
        ),
    }));
  }

  async createEntry(data: {
    ledgerId: string;
    entryType: string;
    amount: number;
    category: string;
    description?: string;
    reference?: string;
    entrySource?: string;
    direction?: string;
  }) {
    await this.findById(data.ledgerId);

    const lastEntry = await this.prisma.ledgerEntry.findFirst({
      where: { ledgerId: data.ledgerId },
      orderBy: { txnSeq: 'desc' },
    });

    const prevHash = lastEntry?.entryHash || null;
    const txnSeq = (lastEntry?.txnSeq ? Number(lastEntry.txnSeq) : 0) + 1;

    const payload = JSON.stringify({
      ledgerId: data.ledgerId,
      entryType: data.entryType,
      amount: data.amount,
      category: data.category,
      txnSeq,
      prevHash,
    });

    const entryHash = crypto.createHash('sha256').update(payload).digest('hex');

    return this.prisma.ledgerEntry.create({
      data: {
        ledgerId: data.ledgerId,
        entryType: data.entryType as never,
        amount: data.amount,
        category: data.category as never,
        description: data.description,
        reference: data.reference,
        entrySource: (data.entrySource || 'SYSTEM') as never,
        direction: (data.direction || 'NO_MOVEMENT') as never,
        prevEntryHash: prevHash,
        entryHash,
      },
    });
  }

  async getEntries(ledgerId: string, page = 1, limit = 50) {
    const skip = (page - 1) * limit;
    const [entries, total] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where: { ledgerId },
        orderBy: { txnSeq: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.ledgerEntry.count({ where: { ledgerId } }),
    ]);

    return { data: entries, total, page, limit, totalPages: Math.ceil(total / limit) };
  }
}
