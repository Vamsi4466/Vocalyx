import { searchBookSegments } from '@/lib/actions/search.actions';
import { NextResponse } from 'next/server';
// import { searchBookSegments } from '@/lib/actions/search.actions';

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

// Values you pass when starting the call (see section 3)
function getCallContext(body: any) {
  const call = body?.message?.call;
  const vars = call?.assistantOverrides?.variableValues ?? {};
  const meta = call?.metadata ?? {};
  return {
    userId: (vars.userId ?? meta.userId) as string | undefined,
    bookId: (vars.bookId ?? meta.bookId) as string | undefined,
  };
}

async function processBookSearch(
  ctx: { userId?: string; bookId?: string },
  argBookId: unknown,
  query: unknown,
) {
  // Prefer the bookId set when the call started over the model's argument
  const bookIdStr = String(ctx.bookId ?? argBookId ?? '');
  const queryStr = String(query ?? '').trim();

  if (!ctx.userId) return { result: 'Unauthorized call' };
  if (!bookIdStr || bookIdStr === 'null' || bookIdStr === 'undefined' || !queryStr) {
    return { result: 'Missing bookId or query' };
  }

  const searchResult = await searchBookSegments(bookIdStr, queryStr, 3, ctx.userId);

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
  // Verify the request really comes from Vapi
  const secret = process.env.VAPI_SERVER_SECRET;
  if (secret && request.headers.get('x-vapi-secret') !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const ctx = getCallContext(body);

    const functionCall = body?.message?.functionCall;
    const toolCallList = body?.message?.toolCallList || body?.message?.toolCalls;

    if (functionCall) {
      const { name, parameters } = functionCall;
      const parsed = parseArgs(parameters);

      if (name === 'searchBook') {
        return NextResponse.json(await processBookSearch(ctx, parsed.bookId, parsed.query));
      }
      return NextResponse.json({ result: `Unknown function: ${name}` });
    }

    if (!toolCallList || toolCallList.length === 0) {
      return NextResponse.json({ results: [{ result: 'No tool calls found' }] });
    }

    const results = [];
    for (const toolCall of toolCallList) {
      const { id, function: func } = toolCall;
      const args = parseArgs(func?.arguments);

      if (func?.name === 'searchBook') {
        const r = await processBookSearch(ctx, args.bookId, args.query);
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