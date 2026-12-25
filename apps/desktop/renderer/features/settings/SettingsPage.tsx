import { useState } from 'react';
import { HardDrive, Network, Percent, Printer, Store, Upload, Users } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { ImportWizard } from './ImportWizard';
import { StoreAndTicketSettings } from './StoreAndTicketSettings';
import { TaxSettings } from './TaxSettings';
import { TerminalsSettings } from './TerminalsSettings';
import { BackupsSettings } from './BackupsSettings';
import { UsersSettings } from './UsersSettings';

type SettingsTab = 'importar' | 'tienda' | 'ticket' | 'impuestos' | 'cajas' | 'respaldos' | 'usuarios';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Upload }> = [
  { id: 'importar', label: 'Importar datos', icon: Upload },
  { id: 'tienda', label: 'Tienda', icon: Store },
  { id: 'ticket', label: 'Ticket', icon: Printer },
  { id: 'impuestos', label: 'Impuestos', icon: Percent },
  { id: 'cajas', label: 'Cajas', icon: Network },
  { id: 'respaldos', label: 'Respaldos', icon: HardDrive },
  { id: 'usuarios', label: 'Usuarios', icon: Users },
];

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('importar');

  return (
    <div className="flex flex-col gap-gutter-md">
      <div
        role="tablist"
        aria-label="Secciones de configuración"
        className="inline-flex flex-wrap p-1 rounded bg-surface-container-lowest border border-outline-variant gap-gutter-xs self-start"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] px-gutter-md py-2 rounded-sm flex items-center gap-gutter-xs font-label text-label-md transition-colors ${
                active
                  ? 'bg-primary text-on-primary'
                  : 'text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'importar' ? (
        <ImportWizard />
      ) : tab === 'tienda' ? (
        <StoreAndTicketSettings section="tienda" />
      ) : tab === 'ticket' ? (
        <StoreAndTicketSettings section="ticket" />
      ) : tab === 'impuestos' ? (
        <TaxSettings />
      ) : tab === 'cajas' ? (
        <TerminalsSettings />
      ) : tab === 'respaldos' ? (
        <BackupsSettings />
      ) : tab === 'usuarios' ? (
        <UsersSettings />
      ) : (
        <Card className="max-w-2xl flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-md text-on-surface">
              {TABS.find((t) => t.id === tab)?.label}
            </h2>
            <Badge variant="neutral">Próxima fase</Badge>
          </div>
          <p className="font-body text-body-md text-on-surface-variant">
            Esta sección de configuración se habilitará en las siguientes fases según el plan de
            implementación.
          </p>
        </Card>
      )}
    </div>
  );
}
