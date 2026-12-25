import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { getDocumentProxy, extractText } from "unpdf";
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { z } from "zod";

import { db } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { embedDocuments } from "@/lib/embeddings";
import { generateSlug, splitIntoSegments, convertFileSize } from "@/lib/utils";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PDF_BYTES = 50 * 1024 * 1024;
const BUCKET = "books";

const Meta = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().min(1).max(200),
  persona: z.string().trim().min(1).max(100),
});

const sanitizeText = (t: string) =>
  t.replace(/\u0000/g, "").replace(/\s+/g, " ").trim();

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let documentId: string | null = null;
  const uploadedPaths: string[] = [];

  const upload = async (path: string, body: Blob, contentType: string) => {
    const { error } = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(path, body, { contentType });
    if (error) throw error;
    uploadedPaths.push(path);
  };

  try {
    const form = await req.formData();
    const file = form.get("file");
    const cover = form.get("cover");
    const meta = Meta.safeParse({
      title: form.get("title"),
      author: form.get("author"),
      persona: form.get("persona"),
    });

    if (!meta.success) {
      return NextResponse.json({ message: "Invalid input" }, { status: 400 });
    }
    if (!(file instanceof File) || file.type !== "application/pdf") {
      return NextResponse.json({ message: "A PDF file is required" }, { status: 400 });
    }
    if (file.size > MAX_PDF_BYTES) {
      return NextResponse.json({ message: "File too large (max 50MB)" }, { status: 413 });
    }

    const slug = generateSlug(meta.data.title);
    const existing = await db.document.findUnique({
      where: { userId_slug: { userId, slug } },
      select: { slug: true },
    });
    if (existing) {
      return NextResponse.json(
        { message: "Book already exists", slug: existing.slug },
        { status: 409 },
      );
    }

    await db.user.upsert({
      where: { id: userId },
      update: {},
      create: { id: userId },
    });

    /* ---- Parse and chunk (per page) ---- */
    const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
    const { text: pages } = await extractText(pdf, { mergePages: false });

    const chunkRecords: { content: string; pageNumber: number }[] = [];
    pages.forEach((pageText, i) => {
      const cleaned = sanitizeText(pageText);
      if (!cleaned) return;
      for (const seg of splitIntoSegments(cleaned, 300, 50)) {
        chunkRecords.push({ content: seg.text, pageNumber: i + 1 });
      }
    });

    if (chunkRecords.length === 0) {
      return NextResponse.json(
        { message: "No text found. Scanned PDFs need OCR." },
        { status: 422 },
      );
    }

    /* ---- Embeddings (Gemini) ---- */
    const embeddings = await embedDocuments(chunkRecords.map((c) => c.content));

    /* ---- Storage ---- */
    const filePath = `${userId}/${randomUUID()}.pdf`;
    await upload(filePath, file, "application/pdf");

    let coverPath: string | null = null;
    if (cover instanceof Blob && cover.size > 0) {
      coverPath = `${userId}/${randomUUID()}-cover.png`;
      await upload(coverPath, cover, cover.type || "image/png");
    }

    /* ---- Database ---- */
    const totalWords = chunkRecords.reduce(
      (n, c) => n + c.content.split(" ").length,
      0,
    );

    const document = await db.document.create({
      data: {
        userId,
        title: meta.data.title,
        slug,
        author: meta.data.author,
        persona: meta.data.persona,
        filePath,
        coverPath,
        pages: pages.length,
        totalWords,
        fileSize: file.size,
        readableSize: convertFileSize(file.size),
      },
    });
    documentId = document.id;

    const BATCH = 50;
    for (let i = 0; i < chunkRecords.length; i += BATCH) {
      const rows = chunkRecords.slice(i, i + BATCH).map((c, j) => {
        const idx = i + j;
        const vector = `[${embeddings[idx].join(",")}]`;
        return Prisma.sql`(${document.id}, ${c.content}, ${c.pageNumber}, ${idx}, ${vector}::extensions.vector)`;
      });

      await db.$executeRaw`
        INSERT INTO "DocumentChunks" ("documentId", content, "pageNumber", "chunkIndex", embedding)
        VALUES ${Prisma.join(rows)}
      `;
    }

    return NextResponse.json({ documentId: document.id, slug });
  } catch (error) {
    console.error(error);
    if (documentId) await db.document.delete({ where: { id: documentId } }).catch(() => {});
    if (uploadedPaths.length) {
      await supabaseAdmin.storage.from(BUCKET).remove(uploadedPaths).catch(() => {});
    }
    return NextResponse.json(
      {
        message:
          process.env.NODE_ENV === "development"
            ? `Upload failed: ${(error as Error).message}`
            : "Something went wrong!",
      },
      { status: 500 },
    );
  }
}