import Navbar from '@/components/Navbar';
import UploadForm from '@/components/UploadForm';
import { auth } from '@clerk/nextjs/server';
import { redirect } from 'next/navigation';
import React from 'react';

const page = async () => {
  const { userId } = await auth();
  if (!userId) redirect('/sign-in');

  return (
    <div>
      <Navbar />
      <main className='new-book'>
        <section className='flex flex-col gap-5 text-center'>
          <h1 className='page-title-xl'>Add a new book</h1>
          <p className='subtitle'>
            Upload a PDF to generate your interactive reading experience
          </p>
        </section>

        <UploadForm />
      </main>
    </div>
  );
};

export default page;