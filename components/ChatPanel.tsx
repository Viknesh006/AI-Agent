"use client";

import {
  useEffect,
  useRef,
  useState,
  useCallback,
  type KeyboardEvent,
  type DragEvent,
} from "react";
import { useUser } from "@clerk/nextjs";
import {
  ArrowUp,
  ImagePlus,
  Loader2,
  X,
  Sparkles,
  Wand2,
  Square,
  ZoomIn,
  FileImage,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { PricingModal } from "@/components/PricingModal";
import type { Message, StatusStep } from "@/types/workspace";
import { BlueTitle } from "./reusables";
import Image from "next/image";
import { toast } from "sonner";

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB raw input limit
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const COMPRESS_MAX_PX = 1280; // long-edge cap for compression
const COMPRESS_QUALITY = 0.82; // JPEG quality after resize

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Compress an image file using an offscreen canvas.
 * Returns { base64, mimeType, blob } where base64 is the raw base64 string
 * (no data-URL prefix) and blob is a JPEG Blob ready for upload.
 */
async function compressImage(
  file: File
): Promise<{ base64: string; mimeType: string; blob: Blob; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;

      // Scale down if needed
      if (width > COMPRESS_MAX_PX || height > COMPRESS_MAX_PX) {
        if (width >= height) {
          height = Math.round((height * COMPRESS_MAX_PX) / width);
          width = COMPRESS_MAX_PX;
        } else {
          width = Math.round((width * COMPRESS_MAX_PX) / height);
          height = COMPRESS_MAX_PX;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas 2D context unavailable"));

      ctx.drawImage(img, 0, 0, width, height);

      // Use original format for GIFs (canvas can't preserve animation anyway)
      const mimeType =
        file.type === "image/gif" ? "image/gif" : "image/jpeg";

      canvas.toBlob(
        (blob) => {
          if (!blob) return reject(new Error("Canvas toBlob returned null"));
          const reader = new FileReader();
          reader.onloadend = () => {
            const dataUrl = reader.result as string;
            // Strip the data:image/...;base64, prefix
            const base64 = dataUrl.split(",")[1];
            resolve({ base64, mimeType, blob, dataUrl });
          };
          reader.readAsDataURL(blob);
        },
        mimeType,
        COMPRESS_QUALITY
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Failed to load image"));
    };
    img.src = objectUrl;
  });
}

// ─── Sub-components ───────────────────────────────────────────────────────────

/** Animated SVG upload-progress ring */
function UploadRing({ progress }: { progress: number }) {
  const r = 14;
  const circ = 2 * Math.PI * r;
  const dash = (progress / 100) * circ;
  return (
    <svg
      className="absolute inset-0 h-full w-full -rotate-90"
      viewBox="0 0 36 36"
    >
      <circle
        cx="18" cy="18" r={r}
        fill="none"
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="3"
      />
      <circle
        cx="18" cy="18" r={r}
        fill="none"
        stroke="rgba(99,179,255,0.85)"
        strokeWidth="3"
        strokeDasharray={`${dash} ${circ}`}
        strokeLinecap="round"
        style={{ transition: "stroke-dasharray 0.2s ease" }}
      />
    </svg>
  );
}

/** Full-screen lightbox */
function Lightbox({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
      onClick={onClose}
      style={{ animation: "lbFadeIn 0.15s ease" }}
    >
      <style>{`
        @keyframes lbFadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes lbScaleIn { from { transform: scale(0.92); opacity: 0 } to { transform: scale(1); opacity: 1 } }
      `}</style>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Full view"
        className="max-h-[85vh] max-w-[85vw] rounded-xl object-contain shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "lbScaleIn 0.15s ease" }}
      />
      <button
        onClick={onClose}
        className="absolute right-5 top-5 flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/70 hover:bg-white/20 hover:text-white transition-colors"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface PendingImage {
  /** Instant local preview (data-URL) shown before upload completes */
  dataUrl: string;
  /** Compressed base64 (no prefix) for multimodal AI calls */
  base64: string;
  mimeType: string;
  fileName: string;
  originalSize: number;
  compressedSize: number;
  /** Remote public URL — set after Supabase upload succeeds */
  remoteUrl: string | null;
  /** Whether Supabase upload failed (will use base64 instead) */
  uploadFailed: boolean;
}

interface ChatPanelProps {
  messages: Message[];
  isGenerating: boolean;
  isImproving: boolean;
  statusLog: StatusStep[];
  credits: number;
  initialPrompt: string | null;
  onGenerate: (prompt: string, imageUrl?: string, imageBase64?: string, imageMimeType?: string) => Promise<void>;
  onStop: () => void;
  userId: string;
  workspaceId: string | null;
  appTitle: string | null;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ChatPanel({
  messages,
  isGenerating,
  isImproving,
  statusLog,
  credits,
  initialPrompt,
  onGenerate,
  onStop,
  userId,
  workspaceId,
  appTitle,
}: ChatPanelProps) {
  const { user } = useUser();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputAreaRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState("");
  const [pending, setPending] = useState<PendingImage | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const hasAutoSubmittedRef = useRef(false);
  const noCredits = credits <= 0;

  const lastMsg = messages[messages.length - 1];
  const isStreamingAssistant = isImproving && lastMsg?.role === "assistant";

  // ─── Auto-resize textarea ────────────────────────────────────────────────────
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  // ─── Auto-scroll ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, isGenerating, isImproving]);

  // ─── Auto-submit initial prompt ───────────────────────────────────────────────
  useEffect(() => {
    if (!initialPrompt || hasAutoSubmittedRef.current || messages.length > 0)
      return;
    hasAutoSubmittedRef.current = true;
    onGenerate(initialPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Clipboard paste ─────────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: ClipboardEvent) => {
      if (isGenerating || isImproving || noCredits || isUploading) return;
      const items = Array.from(e.clipboardData?.items ?? []);
      const imgItem = items.find((it) => it.type.startsWith("image/"));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (file) processFile(file);
    };
    window.addEventListener("paste", handler);
    return () => window.removeEventListener("paste", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGenerating, isImproving, noCredits, isUploading]);

  // ─── Core: compress → preview instantly → upload to Supabase (with base64 fallback) ──

  const processFile = useCallback(
    async (file: File) => {
      // Validate type
      if (!ACCEPTED_TYPES.includes(file.type)) {
        toast.error("Unsupported type. Use JPEG, PNG, WebP, or GIF.");
        return;
      }
      // Validate raw size
      if (file.size > MAX_FILE_SIZE_BYTES) {
        toast.error(`File too large. Max ${formatBytes(MAX_FILE_SIZE_BYTES)}.`);
        return;
      }

      setIsUploading(true);
      setUploadProgress(0);
      setPending(null);

      try {
        // 1️⃣ Compress client-side
        const compressed = await compressImage(file);

        // 2️⃣ Show instant preview with base64 (works even before upload)
        setPending({
          dataUrl: compressed.dataUrl,
          base64: compressed.base64,
          mimeType: compressed.mimeType,
          fileName: file.name,
          originalSize: file.size,
          compressedSize: compressed.blob.size,
          remoteUrl: null,
          uploadFailed: false,
        });

        // 3️⃣ Upload via server route (uses service role key — bypasses RLS)
        const ticker = setInterval(() => {
          setUploadProgress((p) => Math.min(p + Math.random() * 20, 88));
        }, 150);

        try {
          // Build a filename with a stable extension
          const ext =
            compressed.mimeType === "image/gif"
              ? "gif"
              : compressed.mimeType === "image/png"
              ? "png"
              : compressed.mimeType === "image/webp"
              ? "webp"
              : "jpg";
          const blobFile = new File(
            [compressed.blob],
            `image-${Date.now()}.${ext}`,
            { type: compressed.mimeType }
          );

          const form = new FormData();
          form.append("file", blobFile);
          form.append("userId", userId);
          form.append("workspaceId", workspaceId ?? "new");

          const res = await fetch("/api/upload-image", {
            method: "POST",
            body: form,
          });

          clearInterval(ticker);

          if (res.ok) {
            const { url } = await res.json() as { url: string };
            setUploadProgress(100);
            await new Promise((r) => setTimeout(r, 300));
            setPending((prev) =>
              prev ? { ...prev, remoteUrl: url } : prev
            );
          } else {
            const body = await res.json().catch(() => ({ error: res.statusText })) as { error?: string };
            const reason = body.error ?? res.statusText;
            console.warn("[ChatPanel] Server upload failed:", reason);
            setPending((prev) =>
              prev ? { ...prev, uploadFailed: true } : prev
            );
            // Only show a toast for the service-role-key-not-set case
            if (res.status === 503) {
              toast.error(
                "Add SUPABASE_SERVICE_ROLE_KEY to .env.local to enable CDN uploads. AI will still see the image via base64.",
                { duration: 8000 }
              );
            } else {
              toast("CDN upload failed — AI will still see the image.", { icon: "⚠️" });
            }
          }
        } catch (uploadErr) {
          clearInterval(ticker);
          console.warn("[ChatPanel] Upload exception:", uploadErr);
          setPending((prev) =>
            prev ? { ...prev, uploadFailed: true } : prev
          );
          toast("CDN upload failed — AI will still see the image.", { icon: "⚠️" });
        }
      } catch (compressErr) {
        console.error("[ChatPanel] Compression failed:", compressErr);
        toast.error("Failed to process image. Please try another file.");
        setPending(null);
      } finally {
        setIsUploading(false);
        setUploadProgress(0);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [userId, workspaceId]
  );

  const clearPending = () => setPending(null);

  // ─── File input ───────────────────────────────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  };

  // ─── Drag & drop ─────────────────────────────────────────────────────────────
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };
  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!inputAreaRef.current?.contains(e.relatedTarget as Node))
      setIsDragging(false);
  };
  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isGenerating || isImproving || noCredits) return;
    const file = e.dataTransfer.files[0];
    if (file?.type.startsWith("image/")) processFile(file);
  };

  // ─── Submit ───────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed || isGenerating || isImproving || noCredits) return;

    // Prefer remote URL; fall back to base64 if upload failed
    const imageUrl = pending?.remoteUrl ?? undefined;
    const imageBase64 = pending?.uploadFailed ? pending.base64 : undefined;
    const imageMimeType = pending?.uploadFailed ? pending.mimeType : undefined;

    setInput("");
    clearPending();
    await onGenerate(trimmed, imageUrl, imageBase64, imageMimeType);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSubmit =
    input.trim().length > 0 && !isGenerating && !isImproving && !noCredits;

  // Compression savings badge
  const savedPct =
    pending && pending.compressedSize < pending.originalSize
      ? Math.round(
          (1 - pending.compressedSize / pending.originalSize) * 100
        )
      : 0;

  return (
    <>
      {lightboxSrc && (
        <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}

      <div className="flex w-[320px] shrink-0 flex-col bg-[#0d0d0d]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/6 px-2 py-3">
          <BlueTitle>{appTitle}</BlueTitle>
          <PricingModal reason={noCredits ? "credits" : "upgrade"}>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] transition-colors",
                noCredits
                  ? "bg-red-500/15 text-red-400/80 hover:bg-red-500/25"
                  : "bg-white/6 text-white/30 hover:bg-white/10 hover:text-white/50"
              )}
            >
              {noCredits
                ? "No credits · Upgrade"
                : `${credits} credit${credits !== 1 ? "s" : ""}`}
            </span>
          </PricingModal>
        </div>

        {/* Messages */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-3 py-4 [&::-webkit-scrollbar]:hidden"
        >
          {messages.length === 0 && !isGenerating && (
            <div className="flex h-full flex-col items-center justify-center gap-2">
              <p className="text-center text-xs text-white/20">
                Describe what you want to build…
              </p>
              <p className="text-center text-[10px] text-white/12">
                Attach an image · drag &amp; drop · or paste with Ctrl+V
              </p>
            </div>
          )}

          <div className="space-y-4">
            {messages.map((msg, i) => {
              const isLast = i === messages.length - 1;
              const isLiveStream = isLast && isStreamingAssistant;
              // Display: prefer imageUrl; fall back to inline base64
              const displaySrc =
                msg.imageUrl ??
                (msg.imageBase64
                  ? `data:${msg.imageMimeType ?? "image/jpeg"};base64,${msg.imageBase64}`
                  : null);

              return (
                <div key={i}>
                  {msg.role === "user" ? (
                    <div className="flex items-start justify-end gap-2">
                      <div className="max-w-[85%] space-y-1.5">
                        {displaySrc && (
                          <div className="group relative overflow-hidden rounded-xl">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={displaySrc}
                              alt="uploaded"
                              className="max-h-48 w-full rounded-xl object-cover transition-opacity group-hover:opacity-80"
                            />
                            <button
                              onClick={() => setLightboxSrc(displaySrc)}
                              className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100"
                            >
                              <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[11px] text-white/90 backdrop-blur-sm">
                                <ZoomIn className="h-3 w-3" /> View
                              </span>
                            </button>
                          </div>
                        )}
                        <div className="rounded-2xl rounded-br-sm bg-white/10 px-3.5 py-2.5">
                          <p className="text-[13px] leading-relaxed text-white/80 wrap-break-word">
                            {msg.content}
                          </p>
                        </div>
                      </div>
                      {user?.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={user.imageUrl}
                          alt={user.fullName ?? "You"}
                          className="mt-0.5 h-6 w-6 shrink-0 rounded-full"
                        />
                      ) : (
                        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[10px] font-semibold text-white/50">
                          {user?.firstName?.[0] ?? "U"}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-start gap-2">
                      <Image
                        src="/jk-logo-short.jpeg"
                        alt="JK AI Agent"
                        width={24}
                        height={24}
                        unoptimized
                        className="mt-0.5 h-6 w-6 shrink-0 rounded-md"
                      />
                      <div className="min-w-0 rounded-2xl rounded-tl-sm bg-white/5 px-3.5 py-2.5">
                        {isLiveStream && !msg.content ? (
                          <div className="flex items-center gap-2">
                            <Wand2 className="h-3 w-3 shrink-0 text-blue-400/60 animate-pulse" />
                            <span className="text-[12px] text-white/30 animate-pulse">
                              Cline is thinking…
                            </span>
                          </div>
                        ) : isLiveStream && msg.content ? (
                          <div>
                            <div className="mb-1.5 flex items-center gap-1.5">
                              <Wand2 className="h-3 w-3 shrink-0 text-blue-400/60" />
                              <span className="text-[10px] font-medium uppercase tracking-wider text-blue-400/50">
                                Agent reasoning
                              </span>
                            </div>
                            <p className="text-[12px] leading-relaxed text-white/35 wrap-break-word">
                              {msg.content}
                              <span className="ml-0.5 inline-block h-3 w-0.5 animate-[blink_1s_ease-in-out_infinite] bg-blue-400/60 align-middle" />
                            </p>
                          </div>
                        ) : (
                          <div className="prose prose-sm prose-invert max-w-none wrap-break-word text-[13px] leading-relaxed text-white/70 [&_code]:rounded [&_code]:bg-white/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-blue-300/80 [&_code]:text-xs [&_code]:break-all [&_li]:my-0.5 [&_p]:my-1 [&_pre]:overflow-x-auto! [&_pre]:whitespace-pre-wrap! [&_ul]:my-1">
                            <ReactMarkdown>{msg.content}</ReactMarkdown>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Live status steps */}
            {isGenerating && (
              <div className="flex items-start gap-2">
                <Image
                  src="/jk-logo-short.jpeg"
                  alt="JK AI Agent"
                  width={24}
                  height={24}
                  unoptimized
                  className="mt-0.5 h-6 w-6 shrink-0 rounded-md"
                />
                <div className="rounded-2xl rounded-tl-sm bg-white/5 px-3.5 py-3">
                  <div className="space-y-2">
                    {statusLog.map((step, i) => (
                      <div key={i} className="flex items-center gap-2.5">
                        <div className="flex h-4 w-4 shrink-0 items-center justify-center">
                          {step.status === "running" ? (
                            <Loader2 className="h-3 w-3 animate-spin text-blue-400/80" />
                          ) : (
                            <svg className="h-3 w-3 text-white/25" viewBox="0 0 12 12" fill="none">
                              <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </div>
                        <span
                          className={cn(
                            "text-[12px] transition-colors duration-300",
                            step.status === "running" ? "text-white/75" : "text-white/25"
                          )}
                        >
                          {step.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* No-credits banner */}
        {noCredits && (
          <div className="mx-3 mb-2 rounded-xl border border-red-500/15 bg-red-950/40 px-4 py-3">
            <p className="mb-2 text-[12px] font-medium text-red-400/80">
              You&apos;ve used all your credits
            </p>
            <PricingModal reason="credits">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full text-xs active:scale-95 cursor-pointer bg-white text-black px-3">
                <Sparkles className="h-3 w-3" />
                Upgrade plan
              </span>
            </PricingModal>
          </div>
        )}

        {/* Input area */}
        <div
          ref={inputAreaRef}
          className="border-t border-white/6 p-3"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {/* ── Pending image preview card ── */}
          {pending && (
            <div
              className="mb-2 overflow-hidden rounded-xl border border-white/8 bg-white/4"
              style={{ animation: "imgSlideUp 0.2s ease" }}
            >
              <style>{`@keyframes imgSlideUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}`}</style>

              {/* Thumbnail row */}
              <div className="flex items-center gap-2.5 p-2">
                {/* Thumb + ring */}
                <div className="relative h-12 w-12 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pending.dataUrl}
                    alt="preview"
                    className={cn(
                      "h-12 w-12 cursor-pointer rounded-lg object-cover transition-opacity",
                      isUploading ? "opacity-40" : "opacity-100"
                    )}
                    onClick={() => setLightboxSrc(pending.dataUrl)}
                  />
                  {isUploading && <UploadRing progress={uploadProgress} />}
                  {!isUploading && pending.remoteUrl && (
                    <div
                      className="absolute inset-0 flex items-center justify-center"
                      style={{ animation: "popIn 0.2s ease" }}
                    >
                      <style>{`@keyframes popIn{from{transform:scale(0)}to{transform:scale(1)}}`}</style>
                      <CheckCircle2 className="h-4 w-4 text-green-400 drop-shadow-lg" />
                    </div>
                  )}
                  {!isUploading && pending.uploadFailed && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <AlertCircle className="h-4 w-4 text-amber-400 drop-shadow-lg" />
                    </div>
                  )}
                </div>

                {/* File info */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <FileImage className="h-3 w-3 shrink-0 text-blue-400/60" />
                    <p className="truncate text-[11px] text-white/60">
                      {pending.fileName}
                    </p>
                  </div>
                  <p className="text-[10px] text-white/30">
                    {isUploading
                      ? `Uploading… ${Math.round(uploadProgress)}%`
                      : pending.remoteUrl
                      ? `${formatBytes(pending.compressedSize)} · CDN ready ✓`
                      : pending.uploadFailed
                      ? `${formatBytes(pending.compressedSize)} · Saved locally`
                      : formatBytes(pending.compressedSize)}
                  </p>
                </div>

                {/* Remove */}
                <button
                  onClick={clearPending}
                  disabled={isUploading}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/8 text-white/40 transition-colors hover:bg-white/16 hover:text-white disabled:opacity-30"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>

              {/* Compression savings bar */}
              {!isUploading && savedPct > 0 && (
                <div className="border-t border-white/6 px-3 py-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-white/25">
                      {formatBytes(pending.originalSize)} → {formatBytes(pending.compressedSize)}
                    </span>
                    <span className="text-[10px] font-medium text-green-400/70">
                      −{savedPct}% compressed
                    </span>
                  </div>
                  <div className="mt-1 h-0.5 w-full overflow-hidden rounded-full bg-white/6">
                    <div
                      className="h-full rounded-full bg-green-400/50 transition-all duration-500"
                      style={{ width: `${100 - savedPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Text input box ── */}
          <div
            className={cn(
              "rounded-xl border bg-white/4 transition-all duration-200",
              isDragging
                ? "border-blue-400/50 bg-blue-500/8 shadow-[0_0_0_3px_rgba(96,165,250,0.12)]"
                : isGenerating || isImproving
                ? "border-white/4"
                : noCredits
                ? "border-white/4 opacity-60"
                : "border-white/8 hover:border-white/12"
            )}
          >
            {isDragging && (
              <div className="flex items-center gap-2 px-3.5 py-3 text-[12px] text-blue-400/80">
                <ImagePlus className="h-3.5 w-3.5" />
                Drop image to attach
              </div>
            )}

            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isGenerating || isImproving || noCredits}
              placeholder={
                noCredits
                  ? "Upgrade to keep building…"
                  : isImproving
                  ? "Cline is improving your app…"
                  : isGenerating
                  ? "Generating…"
                  : "Ask AI to modify…"
              }
              rows={1}
              className="w-full resize-none bg-transparent px-3.5 pb-2 pt-3 text-[13px] text-white/80 placeholder:text-white/20 focus:outline-none"
              style={{ maxHeight: 160 }}
            />

            <div className="flex items-center justify-between px-2 pb-2">
              {/* Attach button */}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => fileRef.current?.click()}
                disabled={isGenerating || isImproving || isUploading || noCredits}
                title="Attach image · drag & drop · Ctrl+V paste"
                className={cn(
                  "h-7 w-7 rounded-lg transition-colors",
                  pending
                    ? "text-blue-400/70 hover:bg-blue-500/10 hover:text-blue-400"
                    : "text-white/25 hover:bg-white/6 hover:text-white/50",
                  "disabled:opacity-40"
                )}
              >
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" />
                )}
              </Button>

              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={handleFileChange}
              />

              {/* Stop / Send */}
              {isGenerating || isImproving ? (
                <Button
                  size="icon"
                  onClick={onStop}
                  className="h-7 w-7 rounded-lg bg-white/10 text-white/60 hover:bg-white/20 hover:text-white active:scale-95 transition-all"
                >
                  <Square className="h-3 w-3 fill-current" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className={cn(
                    "h-7 w-7 rounded-lg transition-all",
                    canSubmit
                      ? "bg-white text-black hover:bg-white/90 active:scale-95"
                      : "bg-white/8 text-white/20 shadow-none"
                  )}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>

          <p className="mt-1.5 text-center text-[10px] text-white/15">
            {isGenerating || isImproving
              ? "Click ■ to stop generation"
              : pending
              ? "Image attached · ⏎ to send"
              : "⏎ send · drag or paste image to attach"}
          </p>
        </div>
      </div>
    </>
  );
}
