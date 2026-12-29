import React from 'react';
import { Loader2 } from 'lucide-react';

/* =============================================================================
   STUDYFLOW UNIFIED DESIGN SYSTEM TOKENS & ATOMS
   Anti-slop rules enforced:
   - Zero-pill discipline: Clean hairline rectangular tags with rounded-md/lg for metadata.
   - PBR studio surfaces: Pure white with slate-200/90 hairline borders, deep midnight hero, full dark mode support.
   - Typography: Plus Jakarta Sans display & body, JetBrains Mono for data & codes.
   - Colors: Indigo brand (#4f46e5), Emerald success (#059669), Amber attention (#d97706), Rose (#e11d48).
   ============================================================================= */

// Typography Components (Standardized 400 / 600 / 700 hierarchy + text-balance)
export const Display: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <h1
    className={`font-bold tracking-tight text-slate-900 dark:text-white text-[clamp(1.625rem,3vw,2.375rem)] leading-[1.15] text-balance font-sans ${className}`}
  >
    {children}
  </h1>
);

export const PageTitle: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <h2
    className={`font-bold tracking-tight text-slate-900 dark:text-white text-xl sm:text-2xl leading-snug text-balance font-sans ${className}`}
  >
    {children}
  </h2>
);

export const SectionTitle: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <h3
    className={`font-semibold text-slate-900 dark:text-white text-base sm:text-lg tracking-tight leading-snug font-sans ${className}`}
  >
    {children}
  </h3>
);

export const CardTitle: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <h4
    className={`font-semibold text-slate-900 dark:text-white text-sm sm:text-base leading-snug font-sans ${className}`}
  >
    {children}
  </h4>
);

export const Body: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <p className={`text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed font-sans ${className}`}>
    {children}
  </p>
);

export const Caption: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <span className={`text-xs text-slate-500 dark:text-slate-400 font-medium font-sans ${className}`}>
    {children}
  </span>
);

export const MonoData: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <span className={`font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 ${className}`}>
    {children}
  </span>
);

// Button Component with strict touch targets & unified accent tokens
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'dark' | 'outline' | 'amber';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  icon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  icon,
  className = '',
  disabled,
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center font-semibold tracking-tight rounded-xl transition-colors transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 select-none disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 active:scale-[0.98] cursor-pointer';

  const sizeStyles = {
    sm: 'text-xs px-3.5 py-2 gap-1.5 min-h-[40px]',
    md: 'text-xs sm:text-sm px-4 py-2.5 gap-2 min-h-[44px]',
    lg: 'text-sm sm:text-base px-6 py-3 gap-2.5 min-h-[48px]',
  };

  const variantStyles = {
    primary: 'btn-edunova focus-visible:ring-violet-500',
    secondary:
      'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-900/50 border border-violet-200/80 dark:border-violet-800/70 focus-visible:ring-violet-400',
    dark:
      'bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-slate-100 shadow-sm focus-visible:ring-slate-600',
    ghost:
      'bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80 focus-visible:ring-slate-400',
    outline:
      'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 focus-visible:ring-violet-400',
    success:
      'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm focus-visible:ring-emerald-500',
    amber:
      'bg-amber-600 hover:bg-amber-700 text-white shadow-sm focus-visible:ring-amber-500',
    danger:
      'bg-rose-600 hover:bg-rose-700 text-white shadow-sm focus-visible:ring-rose-500',
  };

  return (
    <button
      className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
      <span>{children}</span>
    </button>
  );
};

// Card Component (Single-elevation hairline depth)
export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  interactive?: boolean;
}> = ({ children, className = '', onClick, interactive = false }) => {
  return (
    <div
      onClick={onClick}
      className={`bg-white dark:bg-[#110e2b] rounded-2xl border border-slate-200/85 dark:border-violet-400/15 shadow-xs p-5 sm:p-6 transition-colors transition-shadow duration-150 ${
        interactive
          ? 'cursor-pointer hover:border-violet-300 dark:hover:border-violet-500/45 hover:shadow-md active:scale-[0.99]'
          : ''
      } ${className}`}
    >
      {children}
    </div>
  );
};

// Glass Card Component
export const GlassCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`bg-slate-900/92 text-white border border-violet-400/20 rounded-2xl p-5 sm:p-6 shadow-xl backdrop-blur-md ${className}`}
  >
    {children}
  </div>
);

// Badge Component (clean hairline rectangular tag)
export const Badge: React.FC<{
  children: React.ReactNode;
  variant?: 'indigo' | 'emerald' | 'amber' | 'rose' | 'slate' | 'violet' | 'cyan';
  className?: string;
}> = ({ children, variant = 'indigo', className = '' }) => {
  const variantStyles = {
    indigo: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70',
    emerald: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70',
    amber: 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/70',
    rose: 'bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/70',
    slate: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700',
    violet: 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-800/70',
    cyan: 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-200/80 dark:border-cyan-800/70',
  };

  return (
    <span
      className={`inline-flex items-center text-[11px] font-semibold tracking-wide px-2 py-0.5 rounded-md whitespace-nowrap ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};

// Input Field Component
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  icon?: React.ReactNode;
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  helperText,
  icon,
  className = '',
  ...props
}) => {
  return (
    <div className="space-y-1.5 w-full">
      {label && <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">{label}</label>}
      <div className="relative">
        {icon && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 pointer-events-none">
            {icon}
          </div>
        )}
        <input
          className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-2xl py-3 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 transition ${
            icon ? 'pl-11 pr-4' : 'px-4'
          } ${
            error
              ? 'border-rose-400 focus:ring-rose-500'
              : 'border-slate-200 dark:border-slate-800 focus:border-indigo-500 focus:ring-indigo-500'
          } ${className}`}
          {...props}
        />
      </div>
      {error ? (
        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{error}</p>
      ) : helperText ? (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">{helperText}</p>
      ) : null}
    </div>
  );
};

// Textarea Component
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Textarea: React.FC<TextareaProps> = ({
  label,
  error,
  helperText,
  className = '',
  ...props
}) => {
  return (
    <div className="space-y-1.5 w-full">
      {label && <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">{label}</label>}
      <textarea
        className={`w-full bg-slate-50 dark:bg-slate-950 border rounded-2xl p-4 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 transition resize-none font-sans leading-relaxed ${
          error
            ? 'border-rose-400 focus:ring-rose-500'
            : 'border-slate-200 dark:border-slate-800 focus:border-indigo-500 focus:ring-indigo-500'
        } ${className}`}
        {...props}
      />
      {error ? (
        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">{error}</p>
      ) : helperText ? (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">{helperText}</p>
      ) : null}
    </div>
  );
};

// Empty State Component
export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: {
    label: string;
    onClick: () => void;
  };
}> = ({ icon, title, description, action }) => (
  <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 sm:p-14 text-center border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 space-y-4 max-w-lg mx-auto transition-colors">
    <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto shadow-inner">
      {icon}
    </div>
    <div className="space-y-1">
      <h4 className="font-extrabold text-slate-900 dark:text-white text-base">{title}</h4>
      <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">{description}</p>
    </div>
    {action && (
      <Button variant="primary" size="md" onClick={action.onClick} className="mt-2">
        {action.label}
      </Button>
    )}
  </div>
);
