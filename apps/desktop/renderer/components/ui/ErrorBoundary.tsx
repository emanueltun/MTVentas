import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';
import { Card } from './Card';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Ocurrió un error inesperado en la interfaz.',
    };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error is displayed in fallback UI without sending external telemetry
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="h-screen w-screen bg-surface flex items-center justify-center p-gutter-lg">
        <Card className="max-w-md w-full flex flex-col items-center text-center gap-gutter-md">
          <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center">
            <AlertTriangle className="w-7 h-7" aria-hidden="true" />
          </div>
          <h1 className="font-headline text-headline-lg text-on-surface">Algo salió mal</h1>
          <p className="font-body text-body-md text-on-surface-variant">{this.state.message}</p>
          <Button
            variant="primary"
            onClick={() => window.location.reload()}
            className="min-h-[44px]"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Recargar aplicación
          </Button>
        </Card>
      </div>
    );
  }
}
