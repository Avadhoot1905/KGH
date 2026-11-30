import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export type WalletTransaction = {
  id: string;
  type: "CREDIT" | "DEBIT";
  amount: number;
  description: string;
  date: Date;
};

export type WalletSummary = {
  balance: number;
  transactions: WalletTransaction[];
};

const PENDING_HOLD_WINDOW_MS = 30 * 60 * 1000;

/**
 * Computes accurate Store Wallet balance and ledger from returned orders and wallet-discounted orders.
 * - Credits: RETURNED orders not refunded to original payment method (total + wallet discount restored).
 * - Debits: orders with discount > 0 that are paid/active, plus recent (<30 min) PENDING holds.
 */
export async function getUserWalletSummary(
  userId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma
): Promise<WalletSummary> {
  const pendingCutoff = new Date(Date.now() - PENDING_HOLD_WINDOW_MS);

  const [returnedOrders, walletSpendOrders] = await Promise.all([
    db.order.findMany({
      where: {
        userId,
        status: "RETURNED",
      },
      select: {
        id: true,
        total: true,
        discount: true,
        updatedAt: true,
        payment: { select: { status: true } },
        returnRequests: { select: { reason: true }, take: 1, orderBy: { createdAt: "desc" } },
      },
    }),
    db.order.findMany({
      where: {
        userId,
        discount: { gt: 0 },
        OR: [
          {
            status: {
              in: ["PAID", "SHIPPED", "DELIVERED", "COMPLETED", "RETURN_REQUESTED", "RETURNED"],
            },
          },
          {
            status: "PENDING",
            createdAt: { gte: pendingCutoff },
          },
        ],
      },
      select: {
        id: true,
        discount: true,
        status: true,
        createdAt: true,
      },
    }),
  ]);

  const creditTransactions: WalletTransaction[] = [];
  for (const o of returnedOrders) {
    const refundedToRazorpay = o.payment?.status === "REFUNDED";
    const requestedOriginalPayment = o.returnRequests.some((r) =>
      r.reason.includes("[Refund to: Original Payment Method]")
    );
    if (refundedToRazorpay || requestedOriginalPayment) {
      continue;
    }

    const creditAmount = Number(((o.total || 0) + (o.discount || 0)).toFixed(2));
    if (creditAmount > 0) {
      creditTransactions.push({
        id: `CR-${o.id.slice(-6)}`,
        type: "CREDIT",
        amount: creditAmount,
        description: `Refund Credit for Return Order #${o.id.slice(-6)}`,
        date: o.updatedAt,
      });
    }
  }

  const debitTransactions: WalletTransaction[] = walletSpendOrders
    .filter((o) => (o.discount || 0) > 0)
    .map((o) => ({
      id: `DB-${o.id.slice(-6)}`,
      type: "DEBIT" as const,
      amount: Number(o.discount.toFixed(2)),
      description:
        o.status === "PENDING"
          ? `Wallet Hold for Pending Order #${o.id.slice(-6)}`
          : `Used on Order #${o.id.slice(-6)}`,
      date: o.createdAt,
    }));

  const totalCredited = creditTransactions.reduce((sum, tx) => sum + tx.amount, 0);
  const totalDebited = debitTransactions.reduce((sum, tx) => sum + tx.amount, 0);
  const balance = Math.max(0, Number((totalCredited - totalDebited).toFixed(2)));

  const transactions = [...creditTransactions, ...debitTransactions].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  return { balance, transactions };
}
