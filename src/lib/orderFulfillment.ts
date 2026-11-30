import crypto from "crypto";
import nodemailer from "nodemailer";
import { revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";

/**
 * Constant-time HMAC-SHA256 verification helper for Razorpay client & webhook signatures.
 */
export function verifyRazorpayHmacSignature(
  payloadText: string,
  providedSignature: string,
  secret: string
): boolean {
  if (!payloadText || !providedSignature || !secret) return false;

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(payloadText)
    .digest("hex");

  const providedBuf = Buffer.from(providedSignature, "utf8");
  const expectedBuf = Buffer.from(expectedHex, "utf8");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

async function sendOrderConfirmationEmail(params: {
  email: string;
  fullName: string;
  orderId: string;
  total: number;
  items: Array<{ name: string; quantity: number; price: number }>;
}) {
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASSWORD;
  if (!smtpUser || !smtpPass || !params.email) return;

  try {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: smtpUser, pass: smtpPass },
    });

    const itemsHtml = params.items
      .map(
        (item) =>
          `<li>${item.name} &times; ${item.quantity} &mdash; ₹${Math.round(
            item.price * item.quantity
          ).toLocaleString("en-IN")}</li>`
      )
      .join("");

    await transporter.sendMail({
      from: `"Kathuria Gun House" <${smtpUser}>`,
      to: params.email,
      subject: `Order Confirmed (#${params.orderId.slice(-8)}) - Kathuria Gun House`,
      html: `
        <div style="font-family: Arial, sans-serif; background-color: #0d0d0d; color: #fff; padding: 24px; border-radius: 12px; border: 1px solid #333; max-width: 560px; margin: 0 auto;">
          <h2 style="color: #ff3333; margin-top: 0;">Order Confirmed</h2>
          <p>Hi ${params.fullName || "Customer"},</p>
          <p style="color: #ccc;">Thank you for your purchase at <strong>Kathuria Gun House</strong>. Your payment has been confirmed.</p>
          <p><strong>Order ID:</strong> ${params.orderId}</p>
          <ul style="color: #ddd; line-height: 1.6;">${itemsHtml}</ul>
          <p style="font-size: 16px;"><strong>Total Paid:</strong> ₹${Math.round(params.total).toLocaleString("en-IN")}</p>
          <p style="color: #888; font-size: 12px; margin-top: 24px;">You can track your order anytime in your Profile dashboard.</p>
        </div>
      `,
    });
  } catch (err) {
    console.warn("Order confirmation email failed:", err instanceof Error ? err.message : String(err));
  }
}

export type FulfillCapturedOrderInput = {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string;
  amountInPaise?: number;
  currency?: string;
  eventPayload?: string;
  userId?: string;
};

/**
 * Atomically and idempotently captures payment, marks order PAID, decrements stock safely,
 * and removes only the purchased items from the user's cart.
 */
export async function fulfillCapturedOrder(input: FulfillCapturedOrderInput): Promise<{
  found: boolean;
  alreadyProcessed: boolean;
  orderId?: string;
}> {
  const {
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    amountInPaise,
    currency,
    eventPayload,
    userId,
  } = input;

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: {
        razorpayOrderId,
        ...(userId ? { userId } : {}),
      },
      include: {
        payment: true,
        items: {
          include: {
            product: { select: { name: true } },
          },
        },
      },
    });

    if (!order) {
      return { found: false, alreadyProcessed: false } as const;
    }

    const paidAmount =
      typeof amountInPaise === "number" && Number.isFinite(amountInPaise)
        ? amountInPaise / 100
        : order.total;

    if (order.payment) {
      // Row-level atomic claim so concurrent verify + webhook calls never double-decrement stock
      const claimed = await tx.payment.updateMany({
        where: {
          orderId: order.id,
          status: { not: "CAPTURED" },
        },
        data: {
          razorpayPaymentId,
          status: "CAPTURED",
          amount: paidAmount,
          currency: currency || "INR",
          ...(razorpaySignature ? { razorpaySignature } : {}),
          ...(eventPayload ? { eventPayload } : {}),
        },
      });

      if (claimed.count === 0) {
        return { found: true, alreadyProcessed: true, orderId: order.id } as const;
      }
    } else {
      if (order.status === "PAID") {
        return { found: true, alreadyProcessed: true, orderId: order.id } as const;
      }
      await tx.payment.create({
        data: {
          orderId: order.id,
          razorpayPaymentId,
          status: "CAPTURED",
          amount: paidAmount,
          currency: currency || "INR",
          razorpaySignature: razorpaySignature ?? null,
          eventPayload: eventPayload ?? null,
        },
      });
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: "PAID" },
    });

    const purchasedProductIds = order.items.map((i) => i.productId);
    if (purchasedProductIds.length > 0) {
      await tx.cart.updateMany({
        where: {
          userId: order.userId,
          productId: { in: purchasedProductIds },
          removedAt: null,
        },
        data: { removedAt: new Date() },
      });
    }

    // Atomic conditional stock decrement so concurrent checkouts never push quantity negative
    for (const item of order.items) {
      const updated = await tx.product.updateMany({
        where: {
          id: item.productId,
          quantity: { gte: item.quantity },
        },
        data: {
          quantity: { decrement: item.quantity },
        },
      });

      if (updated.count === 0) {
        console.warn(
          `[OVERSELL_WARNING] Insufficient stock on capture for product ${item.productId} (order ${order.id}, requested ${item.quantity}). Clamping stock to 0.`
        );
        await tx.product.updateMany({
          where: { id: item.productId, quantity: { gt: 0 } },
          data: { quantity: 0 },
        });
      }
    }

    return {
      found: true,
      alreadyProcessed: false,
      orderId: order.id,
      emailPayload: {
        email: order.email,
        fullName: order.fullName,
        orderId: order.id,
        total: paidAmount,
        items: order.items.map((i) => ({
          name: i.product.name,
          quantity: i.quantity,
          price: i.price,
        })),
      },
    } as const;
  });

  if (result.found && !result.alreadyProcessed) {
    revalidateTag("products");
    if ("emailPayload" in result && result.emailPayload) {
      void sendOrderConfirmationEmail(result.emailPayload);
    }
  }

  return {
    found: result.found,
    alreadyProcessed: result.alreadyProcessed,
    orderId: result.orderId,
  };
}

export async function markOrderFailed(params: {
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  eventPayload?: string;
}) {
  await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { razorpayOrderId: params.razorpayOrderId },
      include: { payment: true },
    });

    if (!order || order.status !== "PENDING" || order.payment?.status === "CAPTURED") {
      return;
    }

    await tx.order.update({
      where: { id: order.id },
      data: { status: "FAILED" },
    });

    await tx.payment.updateMany({
      where: { orderId: order.id, status: { not: "CAPTURED" } },
      data: {
        status: "FAILED",
        ...(params.razorpayPaymentId ? { razorpayPaymentId: params.razorpayPaymentId } : {}),
        ...(params.eventPayload ? { eventPayload: params.eventPayload } : {}),
      },
    });
  });
}

export async function markOrderRefunded(params: {
  razorpayPaymentId: string;
  eventPayload?: string;
}) {
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { razorpayPaymentId: params.razorpayPaymentId },
      select: { id: true, orderId: true, status: true },
    });

    if (!payment || payment.status === "REFUNDED") {
      return;
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "REFUNDED",
        ...(params.eventPayload ? { eventPayload: params.eventPayload } : {}),
      },
    });

    await tx.order.update({
      where: { id: payment.orderId },
      data: { status: "RETURNED" },
    });
  });
}
