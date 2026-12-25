import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

const BOOK_ID = '3e861fdf-3610-4e11-9a02-c17154be6e79';
const cases = [
  { id: 'q07', question: 'Which sketch finally satisfied the little prince when he asked for an animal to take home?', word: 'box' },
  { id: 'q09', question: 'What danger do giant trees pose to tiny asteroids if they are not uprooted early?', word: 'split it in pieces' },
  { id: 'q11', question: "Why did the scholar refuse to write the little prince's rose into his giant reference book?", word: 'ephemeral' },
  { id: 'q13', question: 'Why does the narrator worry at the end of the story that the rose might have been destroyed?', word: 'leather strap' },
];

async function main() {
  const { searchBookSegments } = await import('../lib/actions/search.actions');
  const { db } = await import('../lib/db');

  for (const c of cases) {
    // Where does the expected phrase actually live in the book?
    const where = await db.$queryRaw<{ pageNumber: number; chunkIndex: number }[]>`
      SELECT "pageNumber", "chunkIndex" FROM "DocumentChunks"
      WHERE "documentId" = ${BOOK_ID} AND content ILIKE ${'%' + c.word + '%'}
      ORDER BY "chunkIndex" LIMIT 10`;

    const res = await searchBookSegments(BOOK_ID, c.question, 5);

    console.log(`\n=== ${c.id}: "${c.word}" ===`);
    console.log('Phrase is in chunks:', where.length ? where.map(w => `#${w.chunkIndex} (p${w.pageNumber})`).join(', ') : 'NOWHERE (wording mismatch)');
    console.log('Retrieved chunks   :', res.data.map((s: any) => `#${s.segmentIndex} (p${s.pageNumber})`).join(', '));
  }
  await db.$disconnect();
}
main();