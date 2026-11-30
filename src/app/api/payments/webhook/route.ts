import { NextRequest, NextResponse } from 'next/server';
import {
  fulfillCapturedOrder,
  markOrderFailed,
  markOrderRefunded,
  verifyRazorpayHmacSignature,
} from '@/lib/orderFulfillment';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.text();
    const signature = req.headers.get('x-razorpay-signature');
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!signature || !webhookSecret) {
      console.error('Missing Razorpay webhook signature or secret');
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
    }

    if (!verifyRazorpayHmacSignature(body, signature, webhookSecret)) {
      console.error('Invalid webhook signature');
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    let event: {
      event?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; error_description?: string } };
        order?: { entity?: { id?: string; amount_paid?: number; currency?: string } };
        refund?: { entity?: { payment_id?: string } };
      };
    };

    try {
      event = JSON.parse(body);
    } catch {
      return NextResponse.json({ error: 'Malformed webhook JSON' }, { status: 400 });
    }

    const eventType = event.event;
    console.log(`Received webhook event: ${eventType}`);

    switch (eventType) {
      case 'payment.captured': {
        const payment = event.payload?.payment?.entity;
        if (payment?.order_id && payment?.id) {
          await fulfillCapturedOrder({
            razorpayOrderId: payment.order_id,
            razorpayPaymentId: payment.id,
            amountInPaise: payment.amount,
            currency: payment.currency,
            eventPayload: body,
          });
        }
        break;
      }

      case 'order.paid': {
        const orderEntity = event.payload?.order?.entity;
        const paymentEntity = event.payload?.payment?.entity;
        if (orderEntity?.id && paymentEntity?.id) {
          await fulfillCapturedOrder({
            razorpayOrderId: orderEntity.id,
            razorpayPaymentId: paymentEntity.id,
            amountInPaise: orderEntity.amount_paid ?? paymentEntity.amount,
            currency: orderEntity.currency ?? paymentEntity.currency,
            eventPayload: body,
          });
        }
        break;
      }

      case 'payment.failed': {
        const payment = event.payload?.payment?.entity;
        if (payment?.order_id) {
          await markOrderFailed({
            razorpayOrderId: payment.order_id,
            razorpayPaymentId: payment.id,
            eventPayload: body,
          });
        }
        break;
      }

      case 'refund.processed': {
        const refund = event.payload?.refund?.entity;
        if (refund?.payment_id) {
          await markOrderRefunded({
            razorpayPaymentId: refund.payment_id,
            eventPayload: body,
          });
        }
        break;
      }

      default:
        console.log(`Unhandled event type: ${eventType}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Webhook processing error:', error);
    // Return 500 on unexpected DB errors so Razorpay retries delivery
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
