// Encrypts bank account numbers saved in plain text before KYC_ENCRYPTION_KEY existed.
// Shows counts only, unless run with --apply. Never prints a number.
// KYC history is append-only in the database, so old entries there are counted but not changed.
// Run `pnpm build` first. Use the same KYC_ENCRYPTION_KEY as the API.
const { PrismaClient } = require('@prisma/client');
const { encryptField, decryptField, hasEncryptionKey } = require(
  process.env.FIELD_ENCRYPTION_MODULE || '../dist/src/common/crypto/field-encryption',
);

const apply = process.argv.includes('--apply');
const isFull = (value) => typeof value === 'string' && value.length > 4;

async function main() {
  const prisma = new PrismaClient();
  try {
    if (!hasEncryptionKey()) throw new Error('KYC_ENCRYPTION_KEY must be set (at least 32 characters)');
    const details = (
      await prisma.kycDetails.findMany({
        select: { id: true, accountLastFour: true, accountNumberEncrypted: true },
      })
    ).filter((row) => isFull(row.accountLastFour));
    const history = (
      await prisma.kycSubmissionHistory.findMany({ select: { id: true, snapshot: true } })
    ).filter((row) => isFull(row.snapshot?.details?.accountLastFour));
    console.log(`Plain-text account numbers: ${details.length} KYC records, ${history.length} history entries (append-only, left as they are).`);
    if (!apply) {
      console.log('Nothing was changed. Run again with --apply to encrypt them.');
      return;
    }
    await prisma.$transaction(async (tx) => {
      for (const row of details) {
        const encrypted = row.accountNumberEncrypted ?? encryptField(row.accountLastFour, 'bank-account');
        if (!row.accountNumberEncrypted && decryptField(encrypted, 'bank-account') !== row.accountLastFour) {
          throw new Error('Encryption check failed; nothing was changed');
        }
        // Matching on the old value skips a record the customer edited in the meantime.
        await tx.kycDetails.updateMany({
          where: { id: row.id, accountLastFour: row.accountLastFour, accountNumberEncrypted: row.accountNumberEncrypted },
          data: { accountNumberEncrypted: encrypted, accountLastFour: row.accountLastFour.slice(-4) },
        });
      }
    }, { timeout: 120_000 });
    console.log('Done. The KYC records are now encrypted.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
