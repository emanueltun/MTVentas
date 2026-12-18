import type { ReactNode } from 'react';

export function Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <article
      className={`bg-surface-container-lowest border border-outline-variant rounded p-gutter-lg ${className}`}
    >
      {children}
    </article>
  );
}
