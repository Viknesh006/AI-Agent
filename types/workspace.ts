// ─── Workspace & Chat Types ───────────────────────────────────────────────────

export type MessageRole = "user" | "assistant";

export interface Message {
  role: MessageRole;
  content: string;
  /** Public CDN URL (Supabase storage) – preferred for display */
  imageUrl?: string;
  /** Base64-encoded compressed JPEG – used when Supabase upload fails
   *  and for sending as multimodal inline_data to Gemini vision API */
  imageBase64?: string;
  /** MIME type of the base64 data, e.g. "image/jpeg" */
  imageMimeType?: string;
}

export interface FileData {
  files: Record<string, { code: string }>;
  dependencies: Record<string, string>;
  title?: string;
}

export interface StatusStep {
  label: string;
  status: "running" | "done";
}

export interface WorkspaceData {
  id: string;
  title: string | null;
  messages: unknown;
  fileData: unknown;
}

export interface WorkspaceUser {
  id: string;
  credits: number;
  plan: string;
}
