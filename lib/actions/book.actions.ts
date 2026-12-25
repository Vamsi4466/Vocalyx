"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { generateSlug } from "@/lib/utils";
import { Prisma } from "@prisma/client";

async function requireUserId() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");
  return userId;
}

export const checkBookExists = async (title: string) => {
  const userId = await requireUserId();
  return db.document.findUnique({
    where: { userId_slug: { userId, slug: generateSlug(title) } },
  });
};

export const getUserBooks = async () => {
  const userId = await requireUserId();
  return db.document.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
};

export const getBookBySlug = async (slug: string) => {
  const userId = await requireUserId();
  const book = await db.document.findUnique({ where: { userId_slug: { userId, slug } } });
  return book ? { success: true, data: book } : { success: false, error: "Book not found" };
};

export const getBooks = async ({ title }: { title: string }) => {
  const userId = await requireUserId();
  return db.document.findMany({
    where: { userId, title: { contains: title, mode: "insensitive" } },
    orderBy: { updatedAt: "desc" },
  });
};

export const renameBook = async ({
  bookId,
  newTitle,
  path,
}: {
  bookId: string;
  newTitle: string;
  path: string;
}) => {
  const userId = await requireUserId();
  const slug = generateSlug(newTitle);

  if (!slug) {
    return { success: false, error: "Title must contain valid characters." };
  }

  try {
    await db.document.updateMany({
      where: { id: bookId, userId },
      data: { title: newTitle.trim(), slug },
    });

    revalidatePath(path);
    return { success: true };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        success: false,
        error: "You already have a book with this title.",
      };
    }
    throw error;
  }
};


export const deleteBookWithRelations = async ({ bookId, path }: { bookId: string; path: string }) => {
  const userId = await requireUserId();
  const book = await db.document.findFirst({ where: { id: bookId, userId } });
  if (!book) throw new Error("Book not found");

  const files = [book.filePath, book.coverPath].filter(Boolean) as string[];
  await supabaseAdmin.storage.from("books").remove(files);
  await db.document.delete({ where: { id: bookId } }); // chunks cascade
  revalidatePath(path);
};