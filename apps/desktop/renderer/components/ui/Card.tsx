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
      className={`bg-surface-container-lowest border border-outline-variant rounded-lg shadow-[0_1px_2px_rgba(15,41,66,0.05)] p-gutter-lg ${className}`}
    >
      {children}
    </article>
  );
}
