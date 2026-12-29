import React from 'react';
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react';

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-800 ${className}`}
  />
);

export const CardSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div
    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
    role="status"
    aria-label="Loading content"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 min-h-[168px]"
      >
        <div className="flex items-center justify-between gap-3">
          <SkeletonBlock className="h-4 w-24" />
          <SkeletonBlock className="h-5 w-16 rounded-md" />
        </div>
        <SkeletonBlock className="h-5 w-4/5" />
        <SkeletonBlock className="h-3.5 w-full" />
        <SkeletonBlock className="h-3.5 w-2/3" />
        <div className="pt-2 flex items-center justify-between">
          <SkeletonBlock className="h-3 w-20" />
          <SkeletonBlock className="h-7 w-20 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

export const ListSkeleton: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-3" role="status" aria-label="Loading list">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center gap-4 min-h-[82px]"
      >
        <SkeletonBlock className="h-10 w-10 rounded-xl shrink-0" />
        <div className="flex-1 space-y-2 min-w-0">
          <SkeletonBlock className="h-4 w-1/2" />
          <SkeletonBlock className="h-3 w-3/4" />
        </div>
        <SkeletonBlock className="h-8 w-20 rounded-lg shrink-0" />
      </div>
    ))}
  </div>
);

export const AppBootSkeleton: React.FC = () => (
  <div
    className="min-h-dvh edunova-canvas flex"
    role="status"
    aria-label="Loading EduNova workspace"
  >
    <aside className="hidden lg:flex w-[232px] border-r border-violet-200/60 dark:border-violet-400/15 bg-white/80 dark:bg-[#0b0922]/85 p-4 flex-col gap-5 shrink-0">
      <div className="flex items-center gap-3">
        <SkeletonBlock className="h-9 w-9 rounded-xl" />
        <SkeletonBlock className="h-5 w-28" />
      </div>
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: 7 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-9 w-full rounded-lg" />
        ))}
      </div>
      <div className="mt-auto">
        <SkeletonBlock className="h-14 w-full rounded-xl" />
      </div>
    </aside>
    <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto w-full">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-52" />
          <SkeletonBlock className="h-4 w-72" />
        </div>
        <SkeletonBlock className="h-10 w-32 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 min-h-[100px]"
          >
            <SkeletonBlock className="h-3.5 w-20" />
            <SkeletonBlock className="h-7 w-14" />
          </div>
        ))}
      </div>
      <CardSkeleton count={3} />
    </main>
  </div>
);

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className = '',
}) => (
  <div
    className={`rounded-2xl border border-dashed border-violet-200 dark:border-violet-800/60 bg-white/90 dark:bg-[#110e2b]/85 px-6 py-12 text-center flex flex-col items-center justify-center min-h-[220px] ${className}`}
  >
    <div className="w-12 h-12 rounded-2xl bg-violet-50 dark:bg-violet-950/60 text-violet-600 dark:text-violet-400 flex items-center justify-center mb-3.5">
      {icon || <Inbox className="w-5 h-5" />}
    </div>
    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h3>
    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mt-1.5 leading-relaxed">
      {description}
    </p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-4 inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl btn-edunova text-sm font-semibold cursor-pointer whitespace-nowrap"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface PaginationControlsProps {
  page: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}

export const PaginationControls: React.FC<PaginationControlsProps> = ({
  page,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = 'items',
}) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;

  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
      <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
        Showing <strong className="text-slate-900 dark:text-white">{start}</strong>–
        <strong className="text-slate-900 dark:text-white">{end}</strong> of{' '}
        <strong className="text-slate-900 dark:text-white">{totalItems}</strong> {itemLabel}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
          className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#110e2b] text-xs sm:text-sm font-medium text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="w-4 h-4" />
          Prev
        </button>
        <span className="px-2.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
          {safePage} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Next page"
          className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#110e2b] text-xs sm:text-sm font-medium text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          Next
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
