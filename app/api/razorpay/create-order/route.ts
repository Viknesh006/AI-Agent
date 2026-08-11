import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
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
    const razorpay = getRazorpayClient();
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const { planKey, amount: customAmount, currency = "INR", receipt: customReceipt } = body;

    let amountInPaise = customAmount;
    if (!amountInPaise && planKey) {
      const plan = PRICING_PLANS.find((p) => p.key === planKey);
      if (!plan || plan.razorpayPrice === 0) {
        return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
      }
      amountInPaise = plan.razorpayPrice * 100;
    }

    if (!amountInPaise || typeof amountInPaise !== "number" || amountInPaise < 100) {
      return NextResponse.json(
        { error: "Amount must be at least 100 paise" },
        { status: 400 }
      );
    }

    // receipt must be ≤ 40 chars
    const shortId = userId.slice(-8);
    const ts = Date.now().toString().slice(-8);
    const receipt = customReceipt ? String(customReceipt).slice(0, 40) : `rzp_${shortId}_${planKey || "order"}_${ts}`;

    const order = await razorpay.orders.create({
      amount: Math.round(amountInPaise),
      currency,
      receipt,
      notes: {
        userId,
        planKey: planKey || "",
      },
    });

    const keyId = (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? process.env.RAZORPAY_KEY_ID ?? "").trim();

    return NextResponse.json({
      order_id: order.id,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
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
