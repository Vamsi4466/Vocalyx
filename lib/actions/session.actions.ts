"use server";

import { auth } from "@clerk/nextjs/server";

import { EndSessionResult, StartSessionResult } from "@/types";
import { db } from "../db";

export const startVoiceSession = async (
  userId: string,
  bookId: string
): Promise<StartSessionResult> => {
  try {
    // Never trust a client-sent userId: it must match the Clerk session
    const { userId: authId } = await auth();
    if (!authId || authId !== userId) throw new Error("Unauthorized");

    // The book must belong to this user
    const book = await db.document.findFirst({
      where: { id: bookId, userId: authId },
      select: { id: true },
    });
    if (!book) throw new Error("Book not found");

    const session = await db.voiceSession.create({
      data: {
        userId: authId,
        documentId: book.id,
        startedAt: new Date(),
        durationSeconds: 0,
      },
    });

    return { success: true, sessionId: session.id };
  } catch (error) {
    console.error("Error starting voice session", error);

    return {
      success: false,
      error: "Failed to start voice session. Please try again later.",
    };
  }
};

export const endVoiceSession = async (
  sessionId: string,
  durationSeconds: number,
): Promise<EndSessionResult> => {
  try {
    const { userId } = await auth();
    if (!userId) throw new Error("Unauthorized");

    const session = await db.voiceSession.findFirst({
      where: { id: sessionId, userId },
    });
    if (!session) throw new Error("Session not found");

    const endedAt = new Date();
    const elapsed = Math.floor(
      (endedAt.getTime() - session.startedAt.getTime()) / 1000
    );

    await db.voiceSession.update({
      where: { id: session.id },
      data: { endedAt, durationSeconds: elapsed },
    });

    return { success: true };
  } catch (error) {
    console.error("Error ending voice session", error);

    return {
      success: false,
      error: "Failed to end voice session. Please try again later.",
    };
  }
};