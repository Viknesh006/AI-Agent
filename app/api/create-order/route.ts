import { NextRequest, NextResponse } from "next/server";
import Razorpay from "razorpay";
import { PRICING_PLANS } from "@/lib/constants";

function getRazorpayClient() {
  const keyId = (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? process.env.RAZORPAY_KEY_ID ?? "").trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET ?? "").trim();
  if (!keyId || !keySecret) {
    throw new Error("Razorpay credentials are not configured in environment variables.");
  }
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    let amount = body.amount;
    const currency = body.currency || "INR";
    let receipt = body.receipt;

    // If planKey is provided instead of explicit amount, resolve from PRICING_PLANS
    if (!amount && body.planKey) {
      const plan = PRICING_PLANS.find((p) => p.key === body.planKey);
      if (plan && plan.razorpayPrice > 0) {
        amount = plan.razorpayPrice * 100;
      }
    }

    // Minimum amount validation: 100 paise
    if (!amount || typeof amount !== "number" || amount < 100) {
      return NextResponse.json(
        { error: "Amount is required and must be at least 100 paise" },
        { status: 400 }
      );
    }

    if (!receipt) {
      receipt = `rcpt_${Date.now()}`;
    }

    const razorpay = getRazorpayClient();
    const order = await razorpay.orders.create({
      amount: Math.round(amount),
      currency,
      receipt: String(receipt).slice(0, 40),
      notes: body.notes || {},
    });

    return NextResponse.json({
      order_id: order.id,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
    });
  } catch (error: any) {
    console.error("Razorpay create-order error:", error);
    const errorMessage =
      error?.error?.description ||
      error?.description ||
      error?.message ||
      "Failed to create order";
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
