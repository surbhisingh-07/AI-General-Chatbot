import { streamText } from 'ai';

const MAX_MESSAGES = 30;
const MAX_MESSAGE_CHARS = 4000;

export const ALLOWED_MODELS = [
  {
    id: 'google/gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    provider: 'Google',
    description: 'Fast everyday answers & coding',
  },
  {
    id: 'openai/gpt-5-nano',
    label: 'GPT-5 nano',
    provider: 'OpenAI',
    description: 'Ultra-fast, lightweight Q&A',
  },
  {
    id: 'openai/gpt-5-mini',
    label: 'GPT-5 mini',
    provider: 'OpenAI',
    description: 'Balanced speed & reasoning',
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    label: 'Claude Haiku 5.5',
    provider: 'Anthropic',
    description: 'Crisp writing & explanations',
  },
];

const ALLOWED_MODEL_IDS = new Set(ALLOWED_MODELS.map((m) => m.id));
const DEFAULT_MODEL =
  process.env.AI_GATEWAY_MODEL && ALLOWED_MODEL_IDS.has(process.env.AI_GATEWAY_MODEL)
    ? process.env.AI_GATEWAY_MODEL
    : ALLOWED_MODELS[0].id;

const SYSTEM_INSTRUCTIONS =
  'You are AskAnything AI, a helpful, accurate, and friendly general-purpose assistant. ' +
  'Answer questions clearly across any topic — programming, science, math, writing, study help, and everyday questions. ' +
  'Use clean Markdown formatting (headings, bullet lists, and fenced code blocks with language tags) when it improves readability. ' +
  'Be honest if you are unsure about something or cannot verify real-time facts.';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function sanitizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return { error: 'Field "messages" must be a non-empty array.' };
  }

  const trimmed = rawMessages.slice(-MAX_MESSAGES);
  const sanitized = [];

  for (const item of trimmed) {
    if (!item || typeof item !== 'object') {
      return { error: 'Each message must be an object with role and content.' };
    }
    const { role, content } = item;
    if (role !== 'user' && role !== 'assistant') {
      return { error: 'Message role must be "user" or "assistant".' };
    }
    if (typeof content !== 'string') {
      return { error: 'Message content must be a string.' };
    }
    const text = content.trim();
    if (!text) continue;
    if (text.length > MAX_MESSAGE_CHARS) {
      return { error: `Each message must be ${MAX_MESSAGE_CHARS} characters or fewer.` };
    }
    sanitized.push({ role, content: text });
  }

  if (sanitized.length === 0) {
    return { error: 'Please enter a non-empty message.' };
  }
  if (sanitized[sanitized.length - 1].role !== 'user') {
    return { error: 'The latest message must be from the user.' };
  }

  return { messages: sanitized };
}

function mapGatewayError(err) {
  const status = err?.statusCode ?? err?.status ?? 502;
  const rawMessage = String(err?.message || err || 'AI service error.');
  const lower = rawMessage.toLowerCase();

  if (status === 401 || lower.includes('unauthorized') || lower.includes('api key') || lower.includes('oidc')) {
    return {
      status: 401,
      message:
        'AI Gateway authentication failed. On Vercel, ensure AI Gateway is enabled for this project; locally, set AI_GATEWAY_API_KEY or run `vercel env pull`.',
    };
  }
  if (status === 402 || lower.includes('insufficient') || lower.includes('credit') || lower.includes('balance') || lower.includes('budget')) {
    return {
      status: 402,
      message:
        'AI Gateway credits or budget limit reached. Add credits or update your budget in Vercel Dashboard → AI Gateway.',
    };
  }
  if (status === 429 || lower.includes('rate limit')) {
    return {
      status: 429,
      message: 'Too many requests right now. Please wait a moment and try again.',
    };
  }
  return {
    status: 502,
    message: 'Unable to generate a response from the AI model right now. Please try again.',
  };
}

export async function GET() {
  return jsonResponse({
    status: 'ok',
    assistant: 'AskAnything AI',
    defaultModel: DEFAULT_MODEL,
    models: ALLOWED_MODELS,
  });
}

export async function POST(request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400);
  }

  if (!payload || typeof payload !== 'object') {
    return jsonResponse({ error: 'Request body must be a JSON object.' }, 400);
  }

  const { messages, error } = sanitizeMessages(payload.messages);
  if (error) {
    return jsonResponse({ error }, 400);
  }

  const requestedModel = typeof payload.model === 'string' ? payload.model.trim() : DEFAULT_MODEL;
  if (!ALLOWED_MODEL_IDS.has(requestedModel)) {
    return jsonResponse({ error: 'Unsupported model selected.' }, 400);
  }

  const streamErrors = [];
  const result = streamText({
    model: requestedModel,
    instructions: SYSTEM_INSTRUCTIONS,
    messages,
    maxOutputTokens: 1500,
    abortSignal: request.signal,
    onError({ error: streamErr }) {
      streamErrors.push(streamErr);
      console.error('AI Gateway streamText error:', {
        model: requestedModel,
        message: streamErr?.message || String(streamErr),
        statusCode: streamErr?.statusCode ?? streamErr?.status,
      });
    },
  });

  // Pull until the first text delta or error so startup failures return proper HTTP JSON errors.
  const iterator = result.stream[Symbol.asyncIterator]();
  let firstText = null;

  try {
    while (true) {
      const { value: part, done } = await iterator.next();
      if (done) break;
      if (part.type === 'text-delta' && part.text) {
        firstText = part.text;
        break;
      }
      if (part.type === 'error') {
        const mapped = mapGatewayError(part.error);
        return jsonResponse({ error: mapped.message }, mapped.status);
      }
    }
  } catch (err) {
    console.error('AI Gateway initial stream failure:', {
      model: requestedModel,
      message: err?.message || String(err),
      statusCode: err?.statusCode ?? err?.status,
    });
    const mapped = mapGatewayError(err);
    return jsonResponse({ error: mapped.message }, mapped.status);
  }

  if (firstText === null) {
    if (streamErrors.length > 0) {
      const mapped = mapGatewayError(streamErrors[0]);
      return jsonResponse({ error: mapped.message }, mapped.status);
    }
    return jsonResponse({ error: 'The model returned an empty response. Please try again.' }, 502);
  }

  const encoder = new TextEncoder();
  const textStream = new ReadableStream({
    async start(controller) {
      try {
        controller.enqueue(encoder.encode(firstText));
        while (true) {
          const { value: part, done } = await iterator.next();
          if (done) break;
          if (part.type === 'text-delta' && part.text) {
            controller.enqueue(encoder.encode(part.text));
          } else if (part.type === 'error') {
            controller.enqueue(
              encoder.encode('\n\n[Response interrupted due to a provider error.]')
            );
            break;
          }
        }
        controller.close();
      } catch (err) {
        console.error('AI Gateway mid-stream error:', err?.message || String(err));
        controller.close();
      }
    },
    cancel() {
      iterator.return?.().catch(() => {});
    },
  });

  return new Response(textStream, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Model-Id': requestedModel,
    },
  });
}
