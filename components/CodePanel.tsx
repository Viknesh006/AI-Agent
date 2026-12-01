// CodePanel.tsx
/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useEffect, useRef, useState } from "react";
import {
  SandpackProvider,
  SandpackLayout,
  SandpackCodeEditor,
  SandpackPreview,
  SandpackFileExplorer,
  useSandpack,
} from "@codesandbox/sandpack-react";
import { dracula } from "@codesandbox/sandpack-themes";
import {
  Eye,
  Code2,
  Download,
  AlertTriangle,
  Bot,
  Loader2,
  ArrowUp,
} from "lucide-react";
import { RingLoader } from "react-spinners";
import JSZip from "jszip";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PricingModal } from "@/components/PricingModal";
import type { FileData, StatusStep } from "@/types/workspace";

// ─── Placeholder ──────────────────────────────────────────────────────────────

const PLACEHOLDER_FILES = {
  "/App.js": {
    code: `export default function App() {
  return (
    <div style={{
      minHeight: "100vh",
      background: "#0a0a0a",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "system-ui, sans-serif",
    }}>
      <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)" }}>
        <div style={{ fontSize: 40, marginBottom: 16 }}>⚡</div>
        <p style={{ fontSize: 14 }}>Your app will appear here</p>
      </div>
    </div>
  );
}`,
  },
};

// ─── Base dependencies ────────────────────────────────────────────────────────

const BASE_DEPENDENCIES: Record<string, string> = {
  "react-is": "latest",
  "react-router-dom": "latest",
  "lucide-react": "latest",
  recharts: "latest",
  "date-fns": "latest",
  "framer-motion": "latest",
  "react-hook-form": "latest",
  "@hookform/resolvers": "latest",
  zod: "latest",
  "@radix-ui/react-dialog": "latest",
  "@radix-ui/react-dropdown-menu": "latest",
  "@radix-ui/react-tabs": "latest",
  "@radix-ui/react-tooltip": "latest",
  "@radix-ui/react-accordion": "latest",
  "@radix-ui/react-select": "latest",
  axios: "latest",
  clsx: "latest",
  "class-variance-authority": "latest",
  "tailwind-merge": "latest",
};

/**
 * Resolves Sandpack dependencies and pins `three` below 0.186.0 when requested
 * as `latest` or `>=0.186`, because Three.js >=0.186 calls `process.emitWarning`
 * in its CJS entry which is missing in Sandpack's browser `process` shim.
 */
function resolveSandpackDependencies(
  extra?: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = {
    ...BASE_DEPENDENCIES,
    ...(extra ?? {}),
  };

  const threeSpec = merged.three?.trim();
  if (threeSpec) {
    const match = threeSpec.match(/(\d+)\.(\d+)/);
    const isUnsafeVersion =
      threeSpec === "latest" ||
      threeSpec === "*" ||
      (match !== null &&
        (Number(match[1]) > 0 || Number(match[2]) >= 186));
    if (isUnsafeVersion) {
      merged.three = "0.185.0";
    }
  }

  return merged;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type ActiveTab = "preview" | "code";

interface CodePanelProps {
  fileData: FileData | null;
  isGenerating: boolean;
  statusLog: StatusStep[];
  onImprove: (userRequest: string) => Promise<void>;
  onFixError: (error: string) => Promise<void>;
  onFilePatch: (patches: FileData) => void;
  appTitle: string | null;
  isImproving: boolean;
  isProUser: boolean;
}

// ─── File Normalizer & Code Sanitizer ─────────────────────────────────────────

function sanitizeCode(code: string, filepath: string): string {
  if (!code || typeof code !== "string") return code || "";
  let clean = code;

  // 1. Transform lucide-react imports into safe icon getters (prevents undefined icon crashes inside Hero/App)
  clean = clean.replace(
    /import\s+\{([^}]+)\}\s+from\s+["']lucide-react["'];?/g,
    (match, p1) => {
      const items = p1
        .split(",")
        .map((item: string) => {
          const trimmed = item.trim();
          if (!trimmed) return null;
          let name = trimmed;
          let alias = trimmed;
          if (trimmed.includes(" as ")) {
            const parts = trimmed.split(" as ").map((s) => s.trim());
            name = parts[0];
            alias = parts[1];
          }
          const baseName =
            name.endsWith("Icon") && name.length > 4 ? name.slice(0, -4) : name;
          return { name, alias, baseName };
        })
        .filter(Boolean);

      const declarations = (
        items as { name: string; alias: string; baseName: string }[]
      )
        .map(
          ({ name, alias, baseName }) =>
            `const ${alias} = _getLucideIcon("${name}", "${baseName}");`
        )
        .join("\n");

      return `import * as _LucideAll from "lucide-react";\nconst _getLucideIcon = (n, b) => _LucideAll[n] || _LucideAll[b] || _LucideAll.Sparkles || _LucideAll.HelpCircle || (() => null);\n${declarations}`;
    }
  );

  // 2. Ensure component files export both default and named exports
  if (
    filepath !== "/index.js" &&
    filepath !== "/styles.css" &&
    filepath !== "/public/index.html" &&
    filepath !== "/package.json"
  ) {
    const fnMatches = Array.from(
      clean.matchAll(/(?:export\s+)?(?:default\s+)?(?:function|class)\s+([A-Z][A-Za-z0-9_$]*)/g)
    ).map((m) => m[1]);

    const constMatches = Array.from(
      clean.matchAll(/^export\s+(?:const|let|var)\s+([A-Z][A-Za-z0-9_$]*)\s*=/gm)
    ).map((m) => m[1]);

    const allCompNames = Array.from(new Set([...fnMatches, ...constMatches]));

    if (allCompNames.length > 0) {
      const primary = allCompNames[0];

      if (!/export\s+default\b/.test(clean)) {
        clean += `\nexport default ${primary};\n`;
      }

      for (const name of allCompNames) {
        const hasNamed =
          new RegExp(`export\\s+\\{[^}]*\\b${name}\\b[^}]*\\}`).test(clean) ||
          new RegExp(`export\\s+(?:const|function|class|let|var)\\s+${name}\\b`).test(clean);
        if (!hasNamed) {
          clean += `\nexport { ${name} };\n`;
        }
      }
    }
  }

  return clean;
}

function normalizeFiles(
  rawFiles: Record<string, { code: string } | string> | null | undefined
): Record<string, { code: string }> {
  if (!rawFiles || Object.keys(rawFiles).length === 0) {
    return PLACEHOLDER_FILES;
  }

  const normalized: Record<string, { code: string }> = {};

  for (const [rawPath, content] of Object.entries(rawFiles)) {
    let cleanPath = rawPath.trim();
    if (!cleanPath.startsWith("/")) {
      cleanPath = `/${cleanPath}`;
    }

    const rawCode =
      typeof content === "string"
        ? content
        : typeof content === "object" && content !== null && "code" in content
        ? String((content as { code: string }).code)
        : "";

    const code = sanitizeCode(rawCode, cleanPath);
    normalized[cleanPath] = { code };
  }

  if (!normalized["/App.js"]) {
    const altAppKey = Object.keys(normalized).find((k) => {
      const lower = k.toLowerCase();
      return (
        lower === "/app.jsx" ||
        lower === "/app.tsx" ||
        lower === "/src/app.js" ||
        lower === "/src/app.jsx" ||
        lower === "/src/app.tsx"
      );
    });
    if (altAppKey) {
      normalized["/App.js"] = normalized[altAppKey];
    }
  }

  // Auto-generate safe fallback components for any imported local files that were missing
  const existingPaths = new Set(Object.keys(normalized));
  for (const { code } of Object.values(normalized)) {
    const matches = code.matchAll(/from\s+["'](\.\/[^"']+|\.\.\/[^"']+)["']/g);
    for (const match of matches) {
      let relPath = match[1];
      if (!/\.[a-z0-9]+$/i.test(relPath)) {
        relPath += ".js";
      }
      const cleanRel = relPath.replace(/^(\.\/|\.\.\/)+/, "");
      const fullPath = `/${cleanRel}`;
      if (!existingPaths.has(fullPath)) {
        const compName =
          fullPath.split("/").pop()?.replace(/\.[a-z0-9]+$/i, "") || "Component";
        const pascalName = compName.charAt(0).toUpperCase() + compName.slice(1);
        normalized[fullPath] = {
          code: `import React from 'react';\nexport default function ${pascalName}() {\n  return <div className="p-4 border border-dashed border-slate-700 rounded text-slate-400 text-sm">${pascalName} Component</div>;\n}\nexport { ${pascalName} };\n`,
        };
        existingPaths.add(fullPath);
      }
    }
  }

  // Inject custom /index.js with process.emitWarning polyfill and React.createElement safeguard.
  // Use require("./App") after the polyfill so static import hoisting doesn't evaluate
  // dependencies (like three.cjs) before process.emitWarning is defined.
  normalized["/index.js"] = {
    code: `if (typeof process !== "undefined" && process && typeof process.emitWarning !== "function") {
  process.emitWarning = function () {};
}
if (typeof globalThis !== "undefined" && globalThis.process && typeof globalThis.process.emitWarning !== "function") {
  globalThis.process.emitWarning = function () {};
}
if (typeof window !== "undefined" && window.process && typeof window.process.emitWarning !== "function") {
  window.process.emitWarning = function () {};
}
try {
  var _proc = require("process");
  if (_proc && typeof _proc.emitWarning !== "function") {
    _proc.emitWarning = function () {};
  }
} catch (e) {}

var React = require("react");
var ReactDOM = require("react-dom/client");
var _AppModule = require("./App");
var App = _AppModule && _AppModule.default ? _AppModule.default : _AppModule;

if (React && typeof React.createElement === "function") {
  const origCreateElement = React.createElement;
  React.createElement = function (type, props, ...children) {
    if (type === undefined || type === null) {
      const fallbackName = props?.name || "Component";
      type = function FallbackComponent(p) {
        return (
          <span style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            padding: "2px 6px",
            borderRadius: "4px",
            background: "rgba(239, 68, 68, 0.15)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#f87171",
            fontSize: "11px",
            fontFamily: "sans-serif"
          }}>
            ⚠️ {fallbackName}
          </span>
        );
      };
    }
    return origCreateElement.call(this, type, props, ...children);
  };
}

const rootElement = document.getElementById("root");
if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(<App />);
}
`,
  };

  return normalized;
}

// ─── SandpackInner ────────────────────────────────────────────────────────────
// Lives inside SandpackProvider so it can call useSandpack().
// Receives fileData as a prop and uses updateFile() to push code changes
// into the live Sandpack instance without remounting the provider.

function SandpackInner({
  isGenerating,
  statusLog,
  activeTab,
  setActiveTab,
  onImprove,
  onFixError,
  fileData,
  appTitle,
  isImproving,
  isProUser,
}: {
  isGenerating: boolean;
  statusLog: StatusStep[];
  activeTab: ActiveTab;
  setActiveTab: (t: ActiveTab) => void;
  onImprove: (userRequest: string) => Promise<void>;
  onFixError: (error: string) => Promise<void>;
  fileData: FileData | null;
  appTitle: string | null;
  isImproving: boolean;
  isProUser: boolean;
}) {
  const { sandpack, listen } = useSandpack();
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [improveInput, setImproveInput] = useState("");
  const [showImproveInput, setShowImproveInput] = useState(false);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  // Push file content updates into Sandpack without remounting.
  // This runs whenever fileData changes (e.g. after improve completes).
  // SandpackProvider key only changes when the file path set changes,
  // so this is the safe way to update existing file contents.
  const prevFilesRef = useRef<Record<string, { code: string }>>({});
  useEffect(() => {
    if (!fileData?.files) return;
    const normalized = normalizeFiles(fileData.files);
    const prev = prevFilesRef.current;
    for (const [path, { code }] of Object.entries(normalized)) {
      if (prev[path]?.code !== code) {
        sandpack.updateFile(path, code);
      }
    }
    prevFilesRef.current = normalized;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileData?.files]);

  // Listen for Sandpack runtime errors
  useEffect(() => {
    unsubscribeRef.current = listen((msg) => {
      if (
        msg.type === "action" &&
        "action" in msg &&
        msg.action === "show-error"
      ) {
        const errMsg =
          "message" in msg && typeof msg.message === "string"
            ? msg.message
            : "An error occurred in the preview.";
        setPreviewError(errMsg);
        return;
      }
      if (msg.type === "compile") {
        const errMsg =
          "message" in msg && typeof msg.message === "string"
            ? msg.message
            : "Compile error in preview.";
        setPreviewError(errMsg);
        return;
      }
      if (msg.type === "success") {
        setPreviewError(null);
      }
    });
    return () => unsubscribeRef.current?.();
  }, [listen]);

  useEffect(() => {
    if (isGenerating) setPreviewError(null);
  }, [isGenerating]);

  const handleImproveSubmit = async () => {
    const trimmed = improveInput.trim();
    if (!trimmed || isImproving) return;
    setImproveInput("");
    setShowImproveInput(false);
    await onImprove(trimmed);
  };

  // ── Export to ZIP ──────────────────────────────────────────────────────────
  const handleExportZip = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const filesToZip =
        Object.keys(sandpack.files).length > 0
          ? sandpack.files
          : fileData?.files ?? {};

      const dependencies = resolveSandpackDependencies(fileData?.dependencies);

      const zip = new JSZip();

      const packageJson = {
        name: "forge-app",
        version: "1.0.0",
        private: true,
        dependencies: {
          react: "^18.2.0",
          "react-dom": "^18.2.0",
          "react-scripts": "5.0.1",
          ...dependencies,
        },
        scripts: {
          start: "react-scripts start",
          build: "react-scripts build",
        },
        browserslist: {
          production: [">0.2%", "not dead", "not op_mini all"],
          development: ["last 1 chrome version"],
        },
      };
      zip.file("package.json", JSON.stringify(packageJson, null, 2));

      zip.file(
        "public/index.html",
        `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Forge App</title>
    <script src="https://cdn.tailwindcss.com"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`
      );

      for (const [filePath, fileObj] of Object.entries(filesToZip)) {
        const code =
          typeof fileObj === "object" && fileObj !== null && "code" in fileObj
            ? (fileObj as { code: string }).code
            : "";
        const zipPath = filePath.startsWith("/")
          ? `src${filePath}`
          : `src/${filePath}`;
        zip.file(zipPath, code);
      }

      zip.file(
        "src/index.js",
        `import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<React.StrictMode><App /></React.StrictMode>);`
      );

      zip.file(
        "README.md",
        `# Forge App\n\nGenerated with [Forge](https://forge.app).\n\n## Getting started\n\n\`\`\`bash\nnpm install\nnpm start\n\`\`\``
      );

      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const zipName = appTitle
        ? `${appTitle
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")}.zip`
        : "forge-app.zip";
      a.download = zipName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      setIsExporting(false);
    }
  };

  const currentStepLabel =
    statusLog[statusLog.length - 1]?.label ?? "Generating…";

  return (
    <Tabs
      value={activeTab}
      onValueChange={(v) => setActiveTab(v as ActiveTab)}
      className="flex h-full flex-col gap-0"
    >
      {/* Tabs + Actions bar */}
      <div className="flex items-center justify-between border-b border-white/6 px-2">
        <TabsList
          variant="line"
          className="h-auto gap-0 rounded-none bg-transparent p-0"
        >
          <TabsTrigger className="border-b-2 pt-2" value="code">
            <Code2 className="h-3.5 w-3.5" />
            Code
          </TabsTrigger>
          <TabsTrigger className="border-b-2 pt-2" value="preview">
            <Eye className="h-3.5 w-3.5" />
            Preview
          </TabsTrigger>
        </TabsList>

        <div className="flex items-center gap-1.5">
          {/* ── Improve button ── */}
          {isProUser ? (
            showImproveInput ? (
              <div className="flex items-center gap-1.5">
                <div className="relative flex items-center">
                  <Bot className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-violet-400" />
                  <input
                    autoFocus
                    value={improveInput}
                    onChange={(e) => setImproveInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleImproveSubmit();
                      if (e.key === "Escape") setShowImproveInput(false);
                    }}
                    placeholder="What should I improve?"
                    className="h-7 w-56 rounded-md border border-violet-500/30 bg-gradient-to-r from-violet-500/10 via-fuchsia-500/10 to-cyan-500/10 pl-8 pr-3 text-xs text-white/80 placeholder:text-white/30 focus:border-violet-400/50 focus:outline-none focus:shadow-[0_0_10px_rgba(139,92,246,0.2)]"
                  />
                </div>
                <button
                  onClick={handleImproveSubmit}
                  disabled={!improveInput.trim() || isImproving}
                  className="group relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-md border border-violet-500/30 bg-gradient-to-br from-violet-500/20 to-fuchsia-500/20 text-violet-300 transition-all duration-200 hover:border-violet-400/50 hover:from-violet-500/30 hover:to-fuchsia-500/30 hover:shadow-[0_0_10px_rgba(139,92,246,0.3)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isImproving ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ArrowUp className="h-3 w-3" />
                  )}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowImproveInput(true)}
                disabled={isImproving || !fileData}
                className="group relative flex h-7 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border border-white/10 bg-gradient-to-r from-violet-500/10 via-fuchsia-500/10 to-cyan-500/10 px-2.5 text-xs font-medium transition-all duration-300 hover:border-white/20 hover:from-violet-500/20 hover:via-fuchsia-500/20 hover:to-cyan-500/20 hover:shadow-[0_0_12px_rgba(139,92,246,0.3)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="pointer-events-none absolute inset-0 -translate-x-full animate-[shimmer_2.5s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                {isImproving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
                ) : (
                  <Bot className="h-3.5 w-3.5 text-violet-400 transition-colors group-hover:text-violet-300" />
                )}
                <span className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">
                  {isImproving ? "Improving…" : "Improve with Agent"}
                </span>
                {!isImproving && (
                  <span className="rounded-sm bg-violet-500/30 px-1 py-0.5 text-[10px] font-semibold leading-none text-violet-300">
                    PRO
                  </span>
                )}
              </button>
            )
          ) : (
            <PricingModal reason="upgrade">
              <span className="group relative flex h-7 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md border border-white/10 bg-gradient-to-r from-violet-500/10 via-fuchsia-500/10 to-cyan-500/10 px-2.5 text-xs font-medium text-white/60 transition-all duration-300 hover:border-white/20 hover:from-violet-500/20 hover:via-fuchsia-500/20 hover:to-cyan-500/20 hover:text-white/90 hover:shadow-[0_0_12px_rgba(139,92,246,0.3)]">
                <span className="pointer-events-none absolute inset-0 -translate-x-full animate-[shimmer_2.5s_infinite] bg-gradient-to-r from-transparent via-white/10 to-transparent" />
                <Bot className="h-3.5 w-3.5 text-violet-400 transition-colors group-hover:text-violet-300" />
                <span className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">
                  Improve with Agent
                </span>
                <span className="rounded-sm bg-violet-500/30 px-1 py-0.5 text-[10px] font-semibold leading-none text-violet-300">
                  PRO
                </span>
              </span>
            </PricingModal>
          )}

          <Button
            variant="ghost"
            onClick={handleExportZip}
            disabled={isExporting || !fileData}
          >
            {isExporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Download
          </Button>
        </div>
      </div>

      {/* Content area */}
      <div className="relative flex-1 overflow-hidden h-full">
        {(isGenerating || isImproving) && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-6 bg-[#0a0a0a]/85 backdrop-blur-sm">
            <RingLoader color="#60a5fa" size={64} speedMultiplier={0.8} />
            <div className="flex flex-col items-center gap-1.5">
              <p className="text-sm font-medium text-white/60">
                {isImproving ? "Improving with Cline AI…" : currentStepLabel}
              </p>
              <p className="text-xs text-white/20">
                This usually takes 10–20 seconds
              </p>
            </div>
          </div>
        )}

        <SandpackLayout
          style={{
            height: "100vh",
            border: "none",
            borderRadius: 0,
            background: "transparent",
          }}
        >
          <TabsContent
            value="preview"
            keepMounted
            className="mt-0 h-full w-full"
          >
            <SandpackPreview
              style={{ height: "89%" }}
              showOpenInCodeSandbox={false}
            />
          </TabsContent>

          <TabsContent
            value="code"
            keepMounted
            className="mt-0 flex h-full w-full"
          >
            <SandpackFileExplorer
              style={{
                height: "90%",
                width: "180px",
                borderRight: "0.5px solid rgba(255,255,255,0.08)",
              }}
            />
            <SandpackCodeEditor
              style={{ height: "90%", flex: 1 }}
              showTabs
              showLineNumbers
              showInlineErrors
              closableTabs
              readOnly
            />
          </TabsContent>
        </SandpackLayout>
      </div>

      {/* Preview error banner — uses onFixError (Gemini), not onImprove (Cline) */}
      {previewError &&
        !isGenerating &&
        !isImproving &&
        activeTab === "preview" && (
          <div className="absolute inset-x-0 -bottom-3 z-20 border-t border-red-500/20 bg-red-950/99 p-4 pb-6">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400/70" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-red-400/80">
                  Preview error
                </p>
                <p className="break-all text-[11px] text-red-300/50">
                  {previewError}
                </p>
              </div>
              <Button
                onClick={() => onFixError(previewError)}
                variant="destructive"
              >
                <Bot className="h-3 w-3" />
                Fix with AI
              </Button>
            </div>
          </div>
        )}
    </Tabs>
  );
}

// ─── CodePanel (outer) ────────────────────────────────────────────────────────

export function CodePanel({
  fileData,
  isGenerating,
  statusLog,
  onImprove,
  onFixError,
  onFilePatch: _onFilePatch,
  appTitle,
  isImproving,
  isProUser,
}: CodePanelProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("preview");

  useEffect(() => {
    if (fileData) setActiveTab("preview");
  }, [fileData]);

  const files = normalizeFiles(fileData?.files);
  const dependencies = resolveSandpackDependencies(fileData?.dependencies);

  // Key on fileData presence + sorted file paths + content lengths + sorted dependencies.
  // This ensures Sandpack remounts cleanly with fresh code when generation finishes.
  const filePathKey = fileData
    ? "data|" +
      Object.keys(files).sort().join("|") +
      "|" +
      Object.entries(files)
        .map(([k, v]) => `${k}:${v.code.length}`)
        .join("|") +
      "|" +
      Object.keys(dependencies).sort().join("|")
    : "placeholder";

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <SandpackProvider
        key={filePathKey}
        template="react"
        theme={dracula}
        files={files}
        customSetup={{ dependencies }}
        options={{
          externalResources: ["https://cdn.tailwindcss.com"],
          recompileMode: "immediate",
          recompileDelay: 300,
          activeFile: "/App.js",
        }}
      >
        <SandpackInner
          isGenerating={isGenerating}
          statusLog={statusLog}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          onImprove={onImprove}
          onFixError={onFixError}
          fileData={fileData}
          appTitle={appTitle}
          isImproving={isImproving}
          isProUser={isProUser}
        />
      </SandpackProvider>
    </div>
  );
}
