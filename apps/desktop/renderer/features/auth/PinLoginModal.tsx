import { useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import type { PinLoginResponse } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';

export function PinLoginModal({
  onSuccess,
  onClose,
}: {
  onSuccess: (user: PinLoginResponse) => void;
  onClose: () => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loginMut = useMutation({
    mutationFn: () => getApiClient().pinLogin(pin),
    onSuccess: (user) => {
      setError(null);
      onSuccess(user);
    },
    onError: (err) => {
      setPin('');
      setError(err instanceof Error ? err.message : 'PIN incorrecto');
    },
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pin.length >= 4) loginMut.mutate();
        }}
        className="w-full max-w-sm bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-primary" aria-hidden="true" />
            <h2 className="font-headline text-headline-md text-on-surface">Cambiar usuario</h2>
          </div>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-md">Ingresa tu PIN (4–6 dígitos)</span>
          <input
            autoFocus
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            className="min-h-[52px] px-4 rounded border-2 border-primary font-display text-display-md text-center tracking-widest tabular-nums focus:outline-none"
          />
        </label>

        {error && (
          <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-gutter-sm">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" disabled={pin.length < 4 || loginMut.isPending}>
            Entrar
          </Button>
        </div>
      </form>
    </div>
  );
}
