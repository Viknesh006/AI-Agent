# ⚡ AI Agent — Full-Stack Agentic Web App Builder

[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Database-emerald?style=for-the-badge&logo=supabase)](https://supabase.com/)
[![Clerk](https://img.shields.io/badge/Clerk-Auth-6C47FF?style=for-the-badge&logo=clerk)](https://clerk.com/)
[![Razorpay](https://img.shields.io/badge/Razorpay-Payments-02042B?style=for-the-badge&logo=razorpay)](https://razorpay.com/)
[![Vercel](https://img.shields.io/badge/Deployed%20on-Vercel-black?style=for-the-badge&logo=vercel)](https://ai-agent-khaki-zeta.vercel.app)

> **Welcome to AI Agent!** Describe any web application in plain English, and watch the agent generate, run, and refine full-stack React applications in real time directly in your browser.

🌐 **Live Deployment**: [https://ai-agent-khaki-zeta.vercel.app](https://ai-agent-khaki-zeta.vercel.app)  
📁 **GitHub Repository**: [https://github.com/Viknesh006/AI-Agent](https://github.com/Viknesh006/AI-Agent)

---

## 🚀 Key Features

- 🧠 **Natural Language to Full-Stack App**: Generate complete React applications from simple prompts, including component hierarchy, Tailwind styling, and working interactive state.
- ⚡ **Live In-Browser Sandpack Preview**: Real-time rendering and execution with instant hot-reloading using `@codesandbox/sandpack-react`.
- 🤖 **Autonomous Multi-File Improver (Cline SDK Agent)**: Pro-tier AI agent that plans and iteratively improves code across multiple files via streaming tools.
- 🛠️ **Instant "Fix with AI"**: Automatically detects runtime and compilation errors inside the live sandbox and suggests immediate context-aware fixes.
- 🖼️ **Vision & Image-to-Code**: Attach screenshots, sketches, or wireframes to turn visual designs into responsive UI components via Supabase Storage.
- 💳 **Subscription & Credit Management (Razorpay)**: Seamless tier upgrades (Starter & Pro) with automated credit top-up and HMAC-SHA256 signature verification.
- 🔐 **Secure Authentication (Clerk)**: Google OAuth and email login with protected routes and auto-provisioned user records.
- 💾 **Persistent Workspace History**: Every conversation, file state, and dependency set is automatically persisted in Supabase Postgres via Prisma ORM.
- 📦 **One-Click Export to ZIP**: Download a ready-to-run Create React App project with complete dependencies and `package.json`.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | [Next.js 15](https://nextjs.org/) (App Router, Server Actions, React 19) |
| **Language** | [TypeScript](https://www.typescriptlang.org/) |
| **Styling** | [Tailwind CSS v4](https://tailwindcss.com/) + [shadcn/ui](https://ui.shadcn.com/) |
| **Code Editor & Preview** | [Sandpack React](https://sandpack.codesandbox.io/) |
| **AI Models & Engine** | Gemini 3.5 Flash / OpenRouter AI Models |
| **Agentic Framework** | [Cline SDK](https://github.com/cline/cline) (`@cline/sdk`) |
| **Authentication** | [Clerk](https://clerk.com/) |
| **Payments** | [Razorpay SDK](https://razorpay.com/docs/payments/payment-gateway/) |
| **Database & ORM** | [Supabase](https://supabase.com/) Postgres + [Prisma](https://www.prisma.io/) |
| **File / Media Storage** | Supabase Storage (`workspace-images`) |
| **Security & Rate Limiting** | [Arcjet](https://arcjet.com/) |
| **Hosting & Deployment** | [Vercel](https://vercel.com/) |

---

## 📦 Project Architecture

```
AI-Agent/
├── actions/                  # Server actions (Clerk auth sync, tokens)
├── app/
│   ├── api/
│   │   ├── gen-ai-code/      # AI code generation endpoint (Gemini/OpenRouter)
│   │   ├── improve/          # Autonomous Cline SDK improvement agent
│   │   └── razorpay/         # Order creation & payment verification endpoints
│   ├── projects/             # Saved workspaces dashboard
│   ├── workspace/            # Core IDE & sandbox workspace
│   ├── layout.tsx            # Root layout & providers
│   └── page.tsx              # Modern landing page with live prompt bar & pricing
├── components/
│   ├── ChatPanel.tsx         # Streaming chat interface with thinking steps
│   ├── CodePanel.tsx         # Sandpack code explorer, live preview, export to ZIP
│   ├── Header.tsx            # Navigation, plan badges & credits indicator
│   ├── PricingModal.tsx      # Razorpay payment & upgrade modal
│   └── WorkspaceClient.tsx   # Split-screen responsive IDE workspace
├── lib/
│   ├── constants.ts          # Pricing plans, credit tiers & app config
│   ├── prisma.ts             # Prisma DB client singleton
│   └── supabase.ts           # Supabase client & storage utilities
└── prisma/
    └── schema.prisma         # User & Workspace database models
```

---

## 🏁 Getting Started

### Prerequisites

- **Node.js**: v18.18+ or v20+
- **npm** / **pnpm** / **yarn**
- **Accounts**:
  - [Supabase](https://supabase.com/) (Postgres DB & Storage)
  - [Clerk](https://clerk.com/) (Authentication)
  - [Razorpay](https://razorpay.com/) (Payment Gateway)
  - [OpenRouter](https://openrouter.ai/) or [Google AI Studio](https://aistudio.google.com/) (AI Keys)

### 1. Clone the Repository

```bash
git clone https://github.com/Viknesh006/AI-Agent.git
cd AI-Agent
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Setup Environment Variables

Create a `.env.local` file in the root directory:

```env
# Clerk Authentication
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

# Database (Supabase Postgres)
DATABASE_URL="postgresql://postgres.[ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres"
DIRECT_URL="postgresql://postgres.[ref]:[password]@db.[ref].supabase.co:5432/postgres"

# AI Provider Keys
OPENROUTER_API_KEY=sk-or-v1-...
# GEMINI_API_KEY=...

# Razorpay Payments
RAZORPAY_KEY_ID=rzp_live_...
NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_live_...
RAZORPAY_KEY_SECRET=...

# Arcjet Security
ARCJET_KEY=ajkey_...

# App URL
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### 4. Database Migration

```bash
npx prisma generate
npx prisma db push
```

### 5. Run the Local Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 💎 Pricing & Plans

| Plan | Price | Generations / Credits | Features |
|---|---|---|---|
| **Free** | ₹0 | 10 credits / mo | Live Sandpack preview, export to ZIP, basic models |
| **Starter** | ₹100 / mo | 50 credits / mo | Image uploads, vision-to-code, priority generation |
| **Pro** | ₹2,499 / mo | 150 credits / mo | Autonomous Cline SDK Improver, fastest models, priority support |

---

## 🚀 Deployment (Vercel)

1. Push your code to your GitHub repository.
2. Import the repository in [Vercel](https://vercel.com).
3. Set all environment variables from `.env.local` in the Vercel Dashboard under **Project Settings > Environment Variables**.
4. Deploy!

Live URL: **[https://ai-agent-khaki-zeta.vercel.app](https://ai-agent-khaki-zeta.vercel.app)**

---

## 📄 License

This project is open-source and available under the [MIT License](LICENSE).

---

Made with ❤️ by [Viknesh](https://github.com/Viknesh006)
