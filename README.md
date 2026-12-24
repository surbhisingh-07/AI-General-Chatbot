# AskAnything AI — General-Purpose Chatbot

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://askanything-ai-chatbot.vercel.app)

**Live Web App:** [https://askanything-ai-chatbot.vercel.app](https://askanything-ai-chatbot.vercel.app)

A fast, streaming AI chatbot web app powered by **Vercel AI SDK v7** and **Vercel AI Gateway**. Ask questions about anything — coding, science, math, writing, study help, or everyday topics — and switch between live LLM models right from the interface.

> This is a separate project from the rule-based [Student Support Chatbot](https://student-support-chatbot-surbhi.vercel.app) so that the internship assignment remains 100% rule-based and API-free.

## Features

- **Streaming Responses**: Real-time token streaming via Node.js Vercel Functions and Web Streams.
- **Multi-Model Switcher (via Vercel AI Gateway)**:
  - `google/gemini-3.5-flash-lite` (default)
  - `openai/gpt-5-nano`
  - `openai/gpt-5-mini`
  - `anthropic/claude-haiku-5.5`
- **Multi-Turn Memory**: Sends conversation history so follow-up questions work naturally.
- **Safe Markdown Rendering**: Escapes raw HTML first (XSS-safe), then formats headings, bold/italic text, lists, inline code, and fenced code blocks with one-click copy.
- **Controls & UX**: Starter prompts, Stop Generating button, Copy response button, New Chat reset, character counter, and responsive dark UI.
- **Graceful Error Handling**: Clear user-facing messages for auth, credit/budget, or rate-limit errors.

## Tech Stack

- **Backend**: Node.js 22+ serverless function (`api/chat.js`) with `ai` (Vercel AI SDK v7)
- **AI Routing**: Vercel AI Gateway (OIDC on Vercel — no hardcoded API keys)
- **Frontend**: Vanilla HTML, CSS, and JavaScript (`public/`)

## Local Development

```bash
npm install
```

Set an AI Gateway API key in `.env.local` (or link to Vercel and run `vercel env pull`), then run:

```bash
vercel dev
```

## Project Structure

```text
.
├── api/
│   └── chat.js         # Streaming AI Gateway endpoint (GET models, POST chat)
├── public/
│   ├── index.html      # Main chat UI
│   ├── styles.css      # Responsive dark theme styling
│   └── app.js          # Streaming client, safe markdown renderer & state
├── package.json
├── vercel.json
└── README.md
```
