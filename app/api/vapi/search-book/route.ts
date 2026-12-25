import { NextResponse } from 'next/server';
import { searchBookSegments } from '@/lib/actions/search.actions';

type ToolResult = { result: string };

function parseArgs(args: unknown): Record<string, unknown> {
  if (!args) return {};
  if (typeof args === 'string') {
    try {
      return JSON.parse(args);
    } catch {
      return {};
    }
  }
  return args as Record<string, unknown>;
}

// bookId passed via variableValues / metadata when the call starts
function getCallContext(body: any): { bookId?: string } {
  const m = body?.message ?? {};
  const call = m.call ?? {};
  const vars =
    call.assistantOverrides?.variableValues ??
    m.assistant?.variableValues ??
    call.variableValues ??
    {};
  const meta = call.metadata ?? {};
  const bookId = vars.bookId ?? meta.bookId;
  return { bookId: bookId ? String(bookId) : undefined };
}

async function processBookSearch(
  ctxBookId: string | undefined,
  argBookId: unknown,
  query: unknown,
): Promise<ToolResult> {
  // Prefer the bookId set when the call started over the model's argument
  const bookIdStr = String(ctxBookId ?? argBookId ?? '').trim();
  const queryStr = String(query ?? '').trim();

  if (!bookIdStr || bookIdStr === 'null' || bookIdStr === 'undefined' || !queryStr) {
    console.warn('search-book: missing input', {
      hasBook: !!bookIdStr,
      hasQuery: !!queryStr,
    });
    return { result: 'Missing bookId or query' };
  }

  const searchResult = await searchBookSegments(bookIdStr, queryStr, 3);

  console.log('search-book:', {
    bookId: bookIdStr,
    query: queryStr,
    success: searchResult.success,
    hits: searchResult.data?.length ?? 0,
    error: 'error' in searchResult ? searchResult.error : undefined,
  });

  if (!searchResult.success) {
    return { result: 'The book search is temporarily unavailable.' };
  }

  if (!searchResult.data?.length) {
    return { result: 'No information found about this topic in the book.' };
  }

  if (!searchResult.success || !searchResult.data?.length) {
    return { result: 'No information found about this topic in the book.' };
  }

  const combinedText = searchResult.data
    .map((s: { text: string; pageNumber?: number }) =>
      s.pageNumber ? `[Page ${s.pageNumber}] ${s.text}` : s.text,
    )
    .join('\n\n');

  return { result: combinedText };
}

export async function GET() {
  return NextResponse.json({ status: 'ok' });
}

export async function POST(request: Request) {
  // Verify the request really comes from Vapi (only if a secret is configured)
  const secret = process.env.VAPI_SERVER_SECRET;
  if (secret && request.headers.get('x-vapi-secret') !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const ctx = getCallContext(body);

    console.log('vapi ctx:', {
      bookId: ctx.bookId,
      messageKeys: Object.keys(body?.message ?? {}),
      callKeys: Object.keys(body?.message?.call ?? {}),
    });

    const functionCall = body?.message?.functionCall;
    const toolCallList = body?.message?.toolCallList || body?.message?.toolCalls;

    /* ---------- Legacy single functionCall format ---------- */
    if (functionCall) {
      const { name, parameters } = functionCall;
      const parsed = parseArgs(parameters);

      if (name === 'searchBook') {
        return NextResponse.json(
          await processBookSearch(ctx.bookId, parsed.bookId, parsed.query),
        );
      }
      return NextResponse.json({ result: `Unknown function: ${name}` });
    }

    /* ---------- toolCallList format ---------- */
    if (!toolCallList || toolCallList.length === 0) {
      return NextResponse.json({ results: [{ result: 'No tool calls found' }] });
    }

    const results: { toolCallId: string; result: string }[] = [];

    for (const toolCall of toolCallList) {
      const id: string = toolCall?.id;
      const func = toolCall?.function;
      const args = parseArgs(func?.arguments);

      if (func?.name === 'searchBook') {
        const r = await processBookSearch(ctx.bookId, args.bookId, args.query);
        results.push({ toolCallId: id, ...r });
      } else {
        results.push({ toolCallId: id, result: `Unknown function: ${func?.name}` });
      }
    }

    return NextResponse.json({ results });
  } catch (error) {
    console.error('Vapi search-book error:', error);
    return NextResponse.json({ results: [{ result: 'Error processing request' }] });
  }
}