import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/auth';
import { prisma } from '@/lib/prisma';
import { fulfillCapturedOrder, verifyRazorpayHmacSignature } from '@/lib/orderFulfillment';

/**
 * Legacy-compatible order confirmation endpoint.
 * Now strictly requires a valid Razorpay HMAC signature and delegates to idempotent fulfillment
 * (no client-supplied total trust, no double stock decrement).
 */
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const body = await req.json();
    const razorpayOrderId = body?.razorpayOrderId || body?.razorpay_order_id;
    const razorpayPaymentId = body?.razorpayPaymentId || body?.razorpay_payment_id;
    const razorpaySignature = body?.razorpaySignature || body?.razorpay_signature;

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return NextResponse.json(
        { error: 'Missing required Razorpay verification fields' },
        { status: 400 }
      );
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return NextResponse.json({ error: 'Razorpay key secret not configured' }, { status: 500 });
    }

    if (!verifyRazorpayHmacSignature(`${razorpayOrderId}|${razorpayPaymentId}`, razorpaySignature, secret)) {
      return NextResponse.json({ error: 'Invalid payment signature' }, { status: 401 });
    }

    const result = await fulfillCapturedOrder({
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      userId: user.id,
    });

    if (!result.found) {
      return NextResponse.json({ error: 'Order not found for Razorpay payment' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      alreadyProcessed: result.alreadyProcessed,
      orderId: result.orderId,
    });
  } catch (error) {
    console.error('Failed to verify and fulfill order:', error);
    return NextResponse.json({ error: 'Failed to update order record' }, { status: 500 });
  }
}
