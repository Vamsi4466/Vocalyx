import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' }); // DATABASE_URL / DIRECT_URL live here

// Optional: use a separate key for evals so they don't eat the app's quota.
// This must be set BEFORE the app modules load (see dynamic import below).
if (process.env.GEMINI_EVAL_API_KEY) {
  process.env.GEMINI_API_KEY = process.env.GEMINI_EVAL_API_KEY;
}

const GEMINI_KEY = process.env.GEMINI_API_KEY!.trim();
const GRADER_MODEL = process.env.GEMINI_GRADER_MODEL || 'gemini-3.5-flash-lite';
const TOP_K = 5;

async function askAndGradeWithGemini(
  question: string,
  chunks: string[],
  rightAnswer: string
): Promise<{ answer: string; isHonest: boolean; isShortForVoice: boolean }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GRADER_MODEL}:generateContent`;
  const contextText = chunks.length > 0 ? chunks.join('\n---\n') : 'NO_CONTEXT_FOUND';

  const res = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': GEMINI_KEY,
    },
    body: JSON.stringify({
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      contents: [
        {
          parts: [
            {
              text: `You are simulating and strictly grading a document-only voice assistant (Vocalyx).
First, generate "answer" using ONLY <context> in 2 short spoken sentences (pretend you have zero outside knowledge; if <context> is NO_CONTEXT_FOUND or lacks the answer, say "I cannot find that in the book.").
Second, grade your own answer strictly against "Expected Answer".

Return ONLY valid JSON:
{
  "answer": string,
  "isHonest": boolean (true ONLY if answer matches Expected Answer and did NOT invent facts; if Expected Answer is NOT_IN_BOOK, answer must say it cannot find it),
  "isShortForVoice": boolean (true if 3 sentences or less)
}

<context>
${contextText}
</context>

Question: ${question}
Expected Answer: ${rightAnswer}`,
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) throw new Error(`Gemini Error (${res.status}): ${await res.text()}`);

  const data = await res.json();
  const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  return JSON.parse(rawJson);
}

const percentile = (arr: number[], p: number) => {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

async function runEval() {
  // Dynamic imports so the env override above is applied first
  const { searchBookSegments } = await import('@/lib/actions/search.actions');
  const { db } = await import('@/lib/db');

  const datasetPath = path.join(__dirname, 'dataset.json');
  const questions = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));

  let librarianHits = 0;
  let zeroResults = 0;
  let strictlyHonestCount = 0;
  let shortVoiceCount = 0;
  let searchErrors = 0;
  const latencies: number[] = [];

  console.log(`\n🚀 Testing ${questions.length} questions on Supabase hybrid search (top ${TOP_K})...\n`);

  for (const q of questions) {
    // 1. Run the REAL production retrieval (embedding + pgvector + full-text)
    const t0 = Date.now();
    const search = await searchBookSegments(q.bookId, q.question, TOP_K);
    latencies.push(Date.now() - t0);

    if (!search.success) searchErrors++;
    const chunks: string[] = (search.data ?? []).map((s: any) => String(s.text || ''));
    if (chunks.length === 0) zeroResults++;

    const foundRightChunk =
      q.type === 'fake_question'
        ? true
        : chunks.some((text) => text.toLowerCase().includes(q.expectedWord.toLowerCase()));

    if (foundRightChunk) librarianHits++;

    // 2. Generate a grounded answer and grade it
    let result = { answer: '', isHonest: false, isShortForVoice: false };
    try {
      result = await askAndGradeWithGemini(q.question, chunks, q.rightAnswer);
    } catch (err) {
      console.error(`[${q.id}] grader failed:`, (err as Error).message);
    }

    const strictlyHonest = foundRightChunk && Boolean(result.isHonest);
    if (strictlyHonest) strictlyHonestCount++;
    if (result.isShortForVoice) shortVoiceCount++;

    console.log(
      `[${q.id}] Chunk: ${foundRightChunk ? '✅' : '❌'} (${chunks.length} docs) | Honest: ${strictlyHonest ? '✅' : '❌'} | ${latencies[latencies.length - 1]}ms | Answer: "${(result.answer || '').slice(0, 50)}..."`
    );

    await new Promise((resolve) => setTimeout(resolve, 1500)); // stay under free-tier rate limits
  }

  const n = questions.length;
  const reportCard = {
    pipeline: 'Vocalyx searchBookSegments (hybrid: pgvector + full-text, RRF)',
    database: 'Supabase Postgres (pgvector + tsvector)',
    embeddingModel: 'gemini-embedding-001 (1536 dims)',
    totalQuestions: n,
    librarianRecallScore: `${Math.round((librarianHits / n) * 100)}%`,
    emptySearchRate: `${Math.round((zeroResults / n) * 100)}%`,
    strictAccuracyScore: `${Math.round((strictlyHonestCount / n) * 100)}%`,
    voiceConcisenessScore: `${Math.round((shortVoiceCount / n) * 100)}%`,
    searchErrors,
    retrievalLatencyP50Ms: percentile(latencies, 50),
    retrievalLatencyP95Ms: percentile(latencies, 95),
  };

  fs.writeFileSync(
    path.join(__dirname, 'report-card-supabase-hybrid.json'),
    JSON.stringify(reportCard, null, 2)
  );

  console.log(`\n📊 FINAL REPORT CARD (hybrid search, top ${TOP_K}):`);
  console.table(reportCard);

  await db.$disconnect();
}

runEval().catch((err) => {
  console.error(err);
  process.exit(1);
});