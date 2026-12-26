import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import type { BookRecord } from '../shared/types.ts';
import { isSafeImageUrl } from '../shared/libraryRules.ts';

interface BookCoverProps {
  book: Pick<BookRecord, 'title' | 'author' | 'category' | 'coverImageUrl' | 'coverTone'>;
  className?: string;
}

const TONE_STYLES: Record<string, { bg: string; ink: string; accent: string; sub: string }> = {
  forest: {
    bg: 'bg-[#1B4332]',
    ink: 'text-[#F5F7F2]',
    accent: 'border-[#52796F]/60',
    sub: 'text-[#C8DCD2]',
  },
  sage: {
    bg: 'bg-[#6F8F7D]',
    ink: 'text-[#FAFBF8]',
    accent: 'border-[#FAFBF8]/40',
    sub: 'text-[#EBF2EE]',
  },
  slate: {
    bg: 'bg-[#333D39]',
    ink: 'text-[#F4F5F2]',
    accent: 'border-[#8FA39A]/45',
    sub: 'text-[#CFD7D3]',
  },
  sand: {
    bg: 'bg-[#DDD5C7]',
    ink: 'text-[#232926]',
    accent: 'border-[#1B4332]/25',
    sub: 'text-[#525A55]',
  },
};

export function BookCover({ book, className = '' }: BookCoverProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeUrl = isSafeImageUrl(book.coverImageUrl) ? book.coverImageUrl : '';
  const showImage = Boolean(safeUrl) && !imgFailed;
  const tone = TONE_STYLES[book.coverTone || 'forest'] || TONE_STYLES.forest;

  if (showImage) {
    return (
      <div className={`relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-[#EFEFE9] ${className}`}>
        <img
          src={safeUrl}
          alt={`Cover of ${book.title} by ${book.author}`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative aspect-[3/4] w-full overflow-hidden rounded-lg p-5 flex flex-col justify-between ${tone.bg} ${tone.ink} ${className}`}
      role="img"
      aria-label={`Clothbound cover for ${book.title} by ${book.author}`}
    >
      <div className={`h-full w-full border ${tone.accent} p-4 flex flex-col justify-between`}>
        <div className={`flex items-center justify-between text-[11px] tracking-wide ${tone.sub}`}>
          <span className="truncate">{book.category}</span>
          <BookOpen className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
        </div>
        <div className="my-auto py-4">
          <p className="font-display text-lg leading-snug font-semibold line-clamp-4">
            {book.title}
          </p>
        </div>
        <div className={`border-t ${tone.accent} pt-2.5`}>
          <p className={`text-xs truncate ${tone.sub}`}>{book.author}</p>
        </div>
      </div>
    </div>
  );
}
