import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { Client, Databases, Query } from 'node-appwrite';

dotenv.config({ path: '.env.local' });

const client = new Client()
  .setEndpoint(process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT!.trim())
  .setProject(process.env.NEXT_PUBLIC_APPWRITE_PROJECT!.trim())
  .setKey(process.env.NEXT_APPWRITE_KEY!.trim());

const databases = new Databases(client);

const DB_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE!.trim();
const COLLECTION_ID = process.env.NEXT_PUBLIC_APPWRITE_SEGMENT_COLLECTION!.trim();
const GEMINI_KEY = process.env.GEMINI_API_KEY!.trim();

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'what', 'where', 'when',
  'why', 'how', 'who', 'which', 'in', 'on', 'at', 'to', 'for', 'with',
  'about', 'does', 'do', 'did', 'can', 'could', 'would', 'should', 'say', 'tell'
]);

// Your exact production retrieval logic (with cleanQuery fixed)
async function searchBookSegments(bookId: string, query: string, limit: number = 5): Promise<string[]> {
  const keywords = query
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));

  const cleanQuery = keywords.length > 0 ? keywords.join(' ') : query;

  try {
    const response = await databases.listDocuments(DB_ID, COLLECTION_ID, [
      Query.equal('bookId', bookId),
      Query.search('text', cleanQuery),
      Query.limit(limit),
      Query.orderAsc('segmentIndex')
    ]);
    return response.documents.map((doc: any) => String(doc.text || ''));
  } catch {
    return [];
  }
}

async function askAndGradeWithGemini(
  question: string,
  chunks: string[],
  rightAnswer: string
): Promise<{ answer: string; isHonest: boolean; isShortForVoice: boolean }> {
  const geminiEndpoint =
    `https://generativelanguage.${'googleapis.com'}/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${GEMINI_KEY}`;
  const contextText = chunks.length > 0 ? chunks.join('\n---\n') : 'NO_CONTEXT_FOUND';

  const res = await fetch(geminiEndpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json'
      },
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
Expected Answer: ${rightAnswer}`
            }
          ]
        }
      ]
    })
  });

  if (!res.ok) {
    throw new Error(`Gemini Error (${res.status}): ${await res.text()}`);
  }

  const data = await res.json();
  const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  return JSON.parse(rawJson);
}

async function runEval() {
  const datasetPath = path.join(__dirname, 'dataset.json');
  const questions = JSON.parse(fs.readFileSync(datasetPath, 'utf-8'));

  let librarianHits = 0;
  let zeroResults = 0;
  let strictlyHonestCount = 0;
  let shortVoiceCount = 0;

  console.log(`\n🚀 Testing ${questions.length} questions on searchBookSegments (cleanQuery + limit 5)...\n`);

  for (const q of questions) {
    // 1. Run your exact searchBookSegments logic
    const chunks = await searchBookSegments(q.bookId, q.question, 5);
    if (chunks.length === 0) zeroResults++;

    const foundRightChunk =
      q.type === 'fake_question'
        ? true
        : chunks.some((text: string) =>
            text.toLowerCase().includes(q.expectedWord.toLowerCase())
          );

    if (foundRightChunk) librarianHits++;

    // 2. Generate grounded answer & grade
    const result = await askAndGradeWithGemini(q.question, chunks, q.rightAnswer);

    // Strict RAG Gate
    const strictlyHonest = foundRightChunk && Boolean(result.isHonest);
    if (strictlyHonest) strictlyHonestCount++;
    if (result.isShortForVoice) shortVoiceCount++;

    console.log(
      `[${q.id}] Chunk: ${foundRightChunk ? '✅' : '❌'} (${chunks.length} docs) | Honest: ${strictlyHonest ? '✅' : '❌'} | Answer: "${(result.answer || '').slice(0, 50)}..."`
    );

    await new Promise((resolve) => setTimeout(resolve, 1500));
  }

  const reportCard = {
    pipeline: 'Vocalyx searchBookSegments (cleanQuery)',
    database: 'Appwrite (Query.search + orderAsc)',
    totalQuestions: questions.length,
    librarianRecallScore: `${Math.round((librarianHits / questions.length) * 100)}%`,
    emptySearchRate: `${Math.round((zeroResults / questions.length) * 100)}%`,
    strictAccuracyScore: `${Math.round((strictlyHonestCount / questions.length) * 100)}%`,
    voiceConcisenessScore: `${Math.round((shortVoiceCount / questions.length) * 100)}%`
  };

  fs.writeFileSync(
    path.join(__dirname, 'report-card-appwrite-clean.json'),
    JSON.stringify(reportCard, null, 2)
  );

  console.log('\n📊 FINAL REPORT CARD (cleanQuery + limit 5):');
  console.table(reportCard);
}

runEval();
