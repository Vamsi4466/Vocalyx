import { openai } from "@ai-sdk/openai";
import { embed } from "ai";
import { db } from "@/lib/db";

const embeddingModel = openai.embeddingModel("text-embedding-3-small");

export async function searchDocumentChunks(
  documentId: string,
  userId: string,
  query: string,
  limit = 5,
) {
  const { embedding } = await embed({ model: embeddingModel, value: query });
  const vector = `[${embedding.join(",")}]`;

  const rows = await db.$queryRaw<
    { content: string; pageNumber: number; score: number }[]
  >`
    WITH scoped AS (
      SELECT c.id, c.content, c."pageNumber", c.embedding, c.tsv
      FROM "DocumentChunk" c
      JOIN "Document" d ON d.id = c."documentId"
      WHERE c."documentId" = ${documentId} AND d."userId" = ${userId}
    ),
    semantic AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> ${vector}::vector) AS rnk
      FROM scoped
      ORDER BY embedding <=> ${vector}::vector
      LIMIT 20
    ),
    keyword AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(tsv, q) DESC) AS rnk
      FROM scoped, websearch_to_tsquery('english', ${query}) q
      WHERE tsv @@ q
      ORDER BY ts_rank_cd(tsv, q) DESC
      LIMIT 20
    )
    SELECT s.content, s."pageNumber",
           COALESCE(1.0 / (60 + sem.rnk), 0) + COALESCE(1.0 / (60 + kw.rnk), 0) AS score
    FROM scoped s
    LEFT JOIN semantic sem ON sem.id = s.id
    LEFT JOIN keyword kw ON kw.id = s.id
    WHERE sem.id IS NOT NULL OR kw.id IS NOT NULL
    ORDER BY score DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({ ...r, score: Number(r.score) }));
}