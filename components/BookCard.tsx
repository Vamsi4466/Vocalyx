"use client";

import { BookCardProps } from "@/types";
import Link from "next/link";
import Image from "next/image";
import React from "react";
import { convertFileSize } from "@/lib/utils";
import FormattedDateTime from "./FormattedDateTime";
import ActionDropdown from "./ActionDropdown";

const BookCard = ({ book }: any) => {

  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const BUCKET_NAME = "your-bucket-name"; // e.g., "covers" or "books"

  const coverUrl = `${SUPABASE_URL}/storage/v1/object/public/books/${book.coverPath}`;

  return (
    <div className="relative w-36 md:w-40 group">
      {/* Book Cover */}
      <div className="overflow-hidden rounded-lg shadow-lg relative">
        <Link href={`/books/${book.slug}`} className="block">
          {book.coverPath ? (
          <Image
            src={coverUrl}
            alt={book.title}
            width={160}
            height={220}
            unoptimized
            className="w-full h-auto object-cover transition-transform duration-300 group-hover:scale-105"
          />
          ) : (
            <div className="w-full aspect-[160/220] bg-gray-200 flex items-center justify-center text-xs text-gray-500 p-2 text-center">
              {book.title}
            </div>
          )}
        </Link>

        {/* Action Dropdown (top-right corner) */}
        <div
          className="absolute top-2 right-2 z-10"
          onClick={(e) => e.stopPropagation()}
        >
          <ActionDropdown book={book} />
        </div>
      </div>

      {/* Text under cover */}
      <div className="mt-2 text-center space-y-1 cursor-pointer">
        <Link href={`/books/${book.slug}`} className="block">
          <h3 className="text-sm font-semibold text-light-100 line-clamp-2">
            {book.title}
          </h3>
          <p className="text-xs text-light-200 line-clamp-1">{book.author}</p>
          <div className="flex justify-center gap-2 text-[10px] text-light-300 mt-0.5">
            <span>{convertFileSize(book.fileSize)}</span>
            <span>•</span>
            <FormattedDateTime date={book.updatedAt} className="text-light-300" />
          </div>
        </Link>
      </div>
    </div>
  );
};

export default BookCard;