import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/utils';

/* ------------------------------------------------------------------ */
/* Button                                                              */
/* ------------------------------------------------------------------ */

type ButtonVariant = 'primary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white hover:opacity-90',
  ghost: 'bg-transparent text-current hover:bg-muted border border-[rgb(var(--color-border))]',
  danger: 'bg-red-600 text-white hover:bg-red-700',
};

export function Button({ variant = 'primary', className, ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        'inline-flex min-h-10 max-w-full items-center justify-center gap-2 whitespace-normal rounded-md px-4 py-2 text-center text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none',
        buttonVariants[variant],
        className,
      )}
      {...props}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

interface CardProps {
  className?: string;
  children: ReactNode;
  /** Gaya inline opsional — dipakai Library mode list (v1.6.1) untuk
   *  padding + gap yang ikut langkah kepadatan. */
  style?: React.CSSProperties;
}

export function Card({ className, children, style }: CardProps) {
  return (
    <div
      style={style}
      className={cn(
        'min-w-0 break-words rounded-lg border border-[rgb(var(--color-border))] bg-surface p-4 shadow-sm',
        className,
      )}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Badge                                                               */
/* ------------------------------------------------------------------ */

interface BadgeProps {
  className?: string;
  children: ReactNode;
}

export function Badge({ className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center break-words rounded-full bg-muted px-2.5 py-0.5 text-left text-xs font-medium',
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'w-full min-w-0 rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent',
        className,
      )}
      {...props}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Spinner                                                             */
/* ------------------------------------------------------------------ */

export function Spinner({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Memuat"
      className={cn(
        'h-6 w-6 animate-spin rounded-full border-2 border-muted border-t-accent',
        className,
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Skeleton — placeholder loading seukuran konten (minim layout shift) */
/* ------------------------------------------------------------------ */

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-lg bg-muted', className)}
    />
  );
}

/** Grid skeleton kartu untuk halaman daftar. */
export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      role="status"
      aria-label="Memuat"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="rounded-lg border border-[rgb(var(--color-border))] bg-surface p-4"
        >
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="mt-3 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-4/5" />
          <Skeleton className="mt-4 h-6 w-24 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* EmptyState                                                          */
/* ------------------------------------------------------------------ */

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex min-w-0 flex-col items-center justify-center gap-2 break-words rounded-lg border border-dashed border-[rgb(var(--color-border))] px-6 py-12 text-center">
      {icon ? <div className="text-[rgb(var(--color-text-muted))]">{icon}</div> : null}
      <p className="text-base font-medium">{title}</p>
      {description ? (
        <p className="max-w-md break-words text-sm text-[rgb(var(--color-text-muted))]">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* PageHeader                                                          */
/* ------------------------------------------------------------------ */

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-2xl font-bold tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 break-words text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
