import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'icon';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'min-h-[48px] px-gutter-lg py-3 rounded bg-primary text-on-primary shadow-[0_1px_2px_rgba(3,105,161,0.22)] hover:bg-on-primary-container active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:bg-surface-container disabled:text-on-surface-variant disabled:shadow-none disabled:opacity-60 disabled:cursor-not-allowed',
  secondary:
    'min-h-[44px] px-gutter-md py-2.5 rounded bg-surface-container-lowest text-on-surface border border-outline-variant hover:bg-surface-container-low active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 disabled:cursor-not-allowed',
  destructive:
    'min-h-[44px] px-gutter-md py-2.5 rounded bg-error-container text-on-error-container border border-error/20 hover:bg-error hover:text-on-error active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-error disabled:opacity-60 disabled:cursor-not-allowed',
  icon:
    'w-10 h-10 rounded-sm bg-surface-container-lowest text-on-surface-variant border border-outline-variant hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
};

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-gutter-sm font-label text-label-md transition-colors duration-state-change ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
