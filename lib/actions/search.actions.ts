import { db } from "../db";
import { embedQuery } from "../embeddings";
import { STOP_WORDS } from "../constants";
import { serializeData } from "../utils";

export const searchBookSegments = async (
  bookId: string,
  query: string,
  limit: number = 5,
  userId?: string, // verified user ID from the Vapi call
) => {
  try {
    // Keyword side: drop stop words, match ANY remaining term
    const keywords = query
      .toLowerCase()
      .replace(/[^\w\s]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w));

    const keywordQuery = keywords.length > 0 ? keywords.join(" or ") : query;

    // Semantic side: embed the full natural-language question
    const embedding = await embedQuery(query);
    const vector = `[${embedding.join(",")}]`;
    const uid = userId ?? null;

    const rows = await db.$queryRaw<
      { id: string; content: string; pageNumber: number; chunkIndex: number; score: number }[]
    >`
      WITH scoped AS (
        SELECT c.id, c.content, c."pageNumber", c."chunkIndex", c.embedding, c.tsv
        FROM "DocumentChunks" c
        JOIN "Document" d ON d.id = c."documentId"
        WHERE c."documentId" = ${bookId}
          AND (${uid}::text IS NULL OR d."userId" = ${uid}::text)
      ),
      semantic AS (
        SELECT id,
               ROW_NUMBER() OVER (ORDER BY embedding OPERATOR(extensions.<#>) ${vector}::extensions.vector) AS rnk
        FROM scoped
        WHERE embedding IS NOT NULL
        ORDER BY embedding OPERATOR(extensions.<#>) ${vector}::extensions.vector
        LIMIT 20
      ),
      keyword AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(tsv, q) DESC) AS rnk
        FROM scoped, websearch_to_tsquery('english', ${keywordQuery}) q
        WHERE tsv @@ q
        ORDER BY ts_rank_cd(tsv, q) DESC
        LIMIT 20
      )
      SELECT s.id, s.content, s."pageNumber", s."chunkIndex",
             (COALESCE(1.0 / (60 + sem.rnk), 0) + COALESCE(1.0 / (60 + kw.rnk), 0))::float8 AS score
      FROM scoped s
      LEFT JOIN semantic sem ON sem.id = s.id
      LEFT JOIN keyword kw ON kw.id = s.id
      WHERE sem.id IS NOT NULL OR kw.id IS NOT NULL
      ORDER BY score DESC
      LIMIT ${limit}
    `;

    const segments = rows.map((r: { id: any; chunkIndex: any; pageNumber: any; content: any; score: any; }) => ({
      $id: r.id,
      segmentIndex: r.chunkIndex,
      pageNumber: r.pageNumber,
      text: r.content,
      score: r.score,
    }));

    return { success: true, data: serializeData(segments) };
  } catch (error) {
    console.error("Error searching segments:", error);
    return { success: false, error: (error as Error).message, data: [] };
  }
};