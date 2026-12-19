import { useRef, useState } from 'react';
import { Delete, KeyRound, LogIn } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import type { PinLoginResponse } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function PinLoginScreen({
  storeName,
  terminalCode,
  onSuccess,
}: {
  storeName: string;
  terminalCode: string;
  onSuccess: (user: PinLoginResponse) => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loginMut = useMutation({
    mutationFn: (value: string) => getApiClient().pinLogin(value),
    onSuccess: (user) => {
      setError(null);
      setPin('');
      onSuccess(user);
    },
    onError: (err) => {
      setPin('');
      setError(err instanceof Error ? err.message : 'PIN incorrecto');
      inputRef.current?.focus();
    },
  });

  function appendDigit(digit: string) {
    setError(null);
    setPin((prev) => (prev.length < 6 ? prev + digit : prev));
    inputRef.current?.focus();
  }

  function removeDigit() {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
    inputRef.current?.focus();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pin.length >= 4 && !loginMut.isPending) {
      loginMut.mutate(pin);
    }
  }

  return (
    <div className="min-h-screen w-screen bg-surface flex items-center justify-center p-gutter-lg">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl flex flex-col gap-gutter-md"
      >
        <div className="flex flex-col items-center text-center gap-gutter-xs">
          <img
            src="./logo-full.png"
            alt="MTVentas — Punto de Venta"
            className="w-44 h-auto object-contain mb-1"
          />
          <div className="flex items-center gap-gutter-xs">
            <span className="font-title text-title-md text-on-surface">{storeName}</span>
            <Badge variant="neutral">Caja {terminalCode}</Badge>
          </div>
          <p className="font-body text-body-md text-on-surface-variant flex items-center gap-1.5 mt-1">
            <KeyRound className="w-4 h-4 text-primary" aria-hidden="true" />
            Ingresa tu PIN para continuar
          </p>
        </div>

        <input
          ref={inputRef}
          autoFocus
          type="password"
          inputMode="numeric"
          maxLength={6}
          aria-label="PIN de usuario"
          value={pin}
          onChange={(e) => {
            setError(null);
            setPin(e.target.value.replace(/\D/g, '').slice(0, 6));
          }}
          placeholder="••••"
          className="min-h-[56px] px-4 rounded border-2 border-primary bg-surface-container-lowest font-display text-display-md text-center tracking-[0.45em] tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/30"
        />

        {error && (
          <p
            role="alert"
            className="rounded bg-error-container text-on-error-container px-3 py-2 text-center font-label text-label-sm"
          >
            {error}
          </p>
        )}

        <div className="grid grid-cols-3 gap-gutter-xs">
          {KEYPAD_DIGITS.map((d) => (
            <button
              key={d}
              type="button"
              disabled={loginMut.isPending}
              onClick={() => appendDigit(d)}
              className="min-h-[48px] rounded border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low active:bg-surface-container font-headline text-headline-md text-on-surface tabular-nums transition-colors"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={loginMut.isPending || pin.length === 0}
            onClick={() => {
              setError(null);
              setPin('');
              inputRef.current?.focus();
            }}
            className="min-h-[48px] rounded border border-outline-variant bg-surface-container-low hover:bg-surface-container font-label text-label-sm text-on-surface-variant disabled:opacity-50 transition-colors"
          >
            Limpiar
          </button>
          <button
            type="button"
            disabled={loginMut.isPending}
            onClick={() => appendDigit('0')}
            className="min-h-[48px] rounded border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low active:bg-surface-container font-headline text-headline-md text-on-surface tabular-nums transition-colors"
          >
            0
          </button>
          <button
            type="button"
            aria-label="Borrar dígito"
            disabled={loginMut.isPending || pin.length === 0}
            onClick={removeDigit}
            className="min-h-[48px] rounded border border-outline-variant bg-surface-container-low hover:bg-surface-container flex items-center justify-center text-on-surface-variant disabled:opacity-50 transition-colors"
          >
            <Delete className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <Button
          variant="primary"
          type="submit"
          disabled={pin.length < 4 || loginMut.isPending}
          className="min-h-[50px] w-full"
        >
          <LogIn className="w-5 h-5" aria-hidden="true" />
          {loginMut.isPending ? 'Verificando...' : 'Entrar'}
        </Button>
      </form>
    </div>
  );
}
