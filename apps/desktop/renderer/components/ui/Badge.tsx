import type { ReactNode } from 'react';

type BadgeVariant = 'success' | 'warning' | 'error' | 'primary' | 'neutral';

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  success: 'bg-success-container text-on-success-container',
  warning: 'bg-warning-container text-on-warning-container',
  error: 'bg-error-container text-on-error-container',
  primary: 'bg-primary-container text-on-primary-container',
  neutral: 'bg-surface-container-low text-on-surface-variant border border-outline-variant',
};

export function Badge({
  variant = 'neutral',
  children,
  className = '',
}: {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      role="status"
      className={`inline-flex items-center whitespace-nowrap px-3 py-1 rounded-full font-label text-label-sm ${BADGE_CLASSES[variant]} ${className}`}
    >
      {children}
    </span>
  );
}
