import { useState } from 'react';
import { UserPlus, Shield, UserX } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UserRole } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';

export function UsersSettings() {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [role, setRole] = useState<UserRole>('cajero');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => getApiClient().listUsers(),
  });

  const createMut = useMutation({
    mutationFn: () => getApiClient().createUser({ name: name.trim(), pin: pin.trim(), role }),
    onSuccess: () => {
      setName('');
      setPin('');
      setFeedback({ kind: 'ok', text: 'Usuario creado correctamente' });
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleActiveMut = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      getApiClient().updateUser(id, { active }),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Estado actualizado' });
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const users = usersQuery.data ?? [];

  return (
    <div className="flex flex-col gap-gutter-md max-w-4xl">
      <Card className="flex flex-col gap-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <Shield className="w-6 h-6 text-primary" aria-hidden="true" />
          <h2 className="font-headline text-headline-md text-on-surface">
            Usuarios y acceso con PIN
          </h2>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMut.mutate();
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-gutter-sm items-end"
        >
          <label className="md:col-span-5 flex flex-col gap-1">
            <span className="font-label text-label-sm">Nombre</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Luis Ramírez"
              className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md"
            />
          </label>
          <label className="md:col-span-2 flex flex-col gap-1">
            <span className="font-label text-label-sm">PIN (4–6)</span>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md tabular-nums"
            />
          </label>
          <label className="md:col-span-3 flex flex-col gap-1">
            <span className="font-label text-label-sm">Rol</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md"
            >
              <option value="cajero">Cajero</option>
              <option value="admin">Administrador</option>
            </select>
          </label>
          <div className="md:col-span-2">
            <Button variant="primary" type="submit" disabled={createMut.isPending} className="w-full min-h-[42px] py-1.5">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              Agregar
            </Button>
          </div>
        </form>

        {feedback && (
          <p
            className={`rounded px-3 py-2 font-label text-label-sm ${
              feedback.kind === 'ok'
                ? 'bg-success-container text-on-success-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </Card>

      <Card className="overflow-auto p-0">
        <table className="w-full text-left border-collapse text-label-sm">
          <thead className="bg-surface-container-low border-b border-outline-variant">
            <tr>
              <th className="px-4 py-3">Nombre</th>
              <th className="px-4 py-3">Rol</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-center">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-3 font-medium text-on-surface">{u.name}</td>
                <td className="px-4 py-3 capitalize">
                  <Badge variant={u.role === 'admin' ? 'primary' : 'neutral'}>
                    {u.role === 'admin' ? 'Administrador' : 'Cajero'}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <Badge variant={u.active ? 'success' : 'error'}>
                    {u.active ? 'Activo' : 'Inactivo'}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-center">
                  <Button
                    variant="secondary"
                    className="min-h-[34px] px-3 py-1 text-label-sm"
                    onClick={() => toggleActiveMut.mutate({ id: u.id, active: !u.active })}
                  >
                    <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                    {u.active ? 'Desactivar' : 'Reactivar'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
