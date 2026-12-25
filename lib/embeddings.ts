import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { embed, embedMany } from "ai";

const google = createGoogleGenerativeAI({ apiKey: process.env.GEMINI_API_KEY });
const model = google.textEmbeddingModel("gemini-embedding-001");
const DIMS = 1536; // must match vector(1536) in your table

// Gemini only returns unit-length vectors at full size, and your index
// uses inner product, so normalize the shortened vectors ourselves.
const normalize = (v: number[]) => {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
};

export async function embedDocuments(texts: string[]) {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 100) { // Gemini's batch limit
    const { embeddings } = await embedMany({
      model,
      values: texts.slice(i, i + 100),
      providerOptions: {
        google: { outputDimensionality: DIMS, taskType: "RETRIEVAL_DOCUMENT" },
      },
    });
    out.push(...embeddings.map(normalize));
  }
  return out;
}

export async function embedQuery(text: string) {
  const { embedding } = await embed({
    model,
    value: text,
    providerOptions: {
      google: { outputDimensionality: DIMS, taskType: "RETRIEVAL_QUERY" },
    },
  });
  return normalize(embedding);
}