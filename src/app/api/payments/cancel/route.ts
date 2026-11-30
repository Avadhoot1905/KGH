import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { prisma } from "@/lib/prisma";

/**
 * Cancels an unpaid PENDING Razorpay order when the user dismisses checkout,
 * releasing any held Store Wallet credits immediately.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: { id: true },
    });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const razorpayOrderId =
      typeof body?.razorpayOrderId === "string" ? body.razorpayOrderId : "";

    if (!razorpayOrderId) {
      return NextResponse.json({ error: "Missing razorpayOrderId" }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          razorpayOrderId,
          userId: user.id,
          status: "PENDING",
        },
        include: { payment: { select: { status: true } } },
      });

      if (!order || order.payment?.status === "CAPTURED") {
        return;
      }

      await tx.order.update({
        where: { id: order.id },
        data: { status: "CANCELLED" },
      });

      await tx.payment.updateMany({
        where: { orderId: order.id, status: "PENDING" },
        data: { status: "FAILED" },
      });
    });

    return NextResponse.json({ cancelled: true });
  } catch (error) {
    console.error("Failed to cancel pending order:", error);
    return NextResponse.json({ error: "Failed to cancel pending order" }, { status: 500 });
  }
}
