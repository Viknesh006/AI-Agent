/* eslint-disable @typescript-eslint/no-explicit-any */
// app/api/upload-image/route.ts
//
// Server-side image upload endpoint.
// Uses the Supabase SERVICE ROLE KEY (bypasses all RLS policies) so uploads
// always succeed regardless of bucket policies.
// Also auto-creates the bucket if it doesn't exist yet.

import { auth } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

const BUCKET = "workspace-images";
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

function getAdminClient(): any {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key || key === "your_service_role_key_here") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is not set in .env.local. " +
        "Get it from: Supabase Dashboard → Project Settings → API → service_role (secret)"
    );
  }

  return createClient(url, key, { auth: { persistSession: false } });
}

async function ensureBucket(supabase: any): Promise<void> {
  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    const exists = (buckets ?? []).some((b: any) => b.name === BUCKET);
    if (!exists) {
      await supabase.storage.createBucket(BUCKET, {
        public: true,
        fileSizeLimit: MAX_BYTES,
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
      });
    }
  } catch {
    // Non-fatal — if bucket creation fails the upload will surface a clear error
  }
}

export async function POST(request: NextRequest) {
  // Must be authenticated
  const { userId: clerkId } = await auth();
  if (!clerkId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let supabase: any;
  try {
    supabase = getAdminClient();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[upload-image]", msg);
    return Response.json({ error: msg }, { status: 503 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = formData.get("file") as File | null;
  const userId = (formData.get("userId") as string | null) ?? clerkId;
  const workspaceId = (formData.get("workspaceId") as string | null) ?? "new";

  if (!file || !(file instanceof File)) {
    return Response.json({ error: "No file provided" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json(
      { error: `File too large. Max ${MAX_BYTES / (1024 * 1024)} MB.` },
      { status: 413 }
    );
  }

  const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
  if (!allowedTypes.includes(file.type)) {
    return Response.json(
      { error: `Unsupported file type: ${file.type}` },
      { status: 415 }
    );
  }

  await ensureBucket(supabase);

  const extMap: Record<string, string> = {
    "image/gif": "gif",
    "image/png": "png",
    "image/webp": "webp",
    "image/jpeg": "jpg",
  };
  const ext = extMap[file.type] ?? "jpg";
  const path = `${userId}/${workspaceId}/${Date.now()}.${ext}`;

  const arrayBuffer = await file.arrayBuffer();
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, arrayBuffer, { contentType: file.type, upsert: true });

  if (uploadError) {
    console.error("[upload-image] Upload failed:", uploadError.message);
    return Response.json(
      { error: `Upload failed: ${uploadError.message}` },
      { status: 500 }
    );
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return Response.json({ url: data.publicUrl }, { status: 200 });
}

export const runtime = "nodejs";
