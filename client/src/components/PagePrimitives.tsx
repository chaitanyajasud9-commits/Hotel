import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useLocalization } from '../localization/LocalizationContext';

export function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: string; action?: ReactNode }) {
  const { translate } = useLocalization();
  return <div className="page-heading"><div><div className="eyebrow">{translate(eyebrow)}</div><h1>{translate(title)}</h1>{description && <p>{translate(description)}</p>}</div>{action && <div className="page-action">{action}</div>}</div>;
}

export function ErrorBanner({ message }: { message: string }) {
  const { translate } = useLocalization();
  return <div className="error-banner"><span>{translate(message)}</span><button aria-label={translate('Dismiss')} onClick={(event) => event.currentTarget.parentElement?.remove()}><X size={15} /></button></div>;
}

export function EmptyState({ title, text, icon, action }: { title: string; text: string; icon: ReactNode; action?: ReactNode }) {
  const { translate } = useLocalization();
  return <div className="empty-state"><span className="empty-illustration">{icon}</span><h2>{translate(title)}</h2><p>{translate(text)}</p>{action}</div>;
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const { translate } = useLocalization();
  return <div className="page-loading" role="status" aria-live="polite"><span className="spinner-border spinner-border-sm" aria-hidden="true" />{translate(label)}</div>;
}
