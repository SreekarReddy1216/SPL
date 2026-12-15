import type { ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  Info,
  Loader2,
  Minus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { MarketTrend } from '../../types/league';

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function SectionHeader({ eyebrow, title, subtitle, actions }: SectionHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-outline pb-3">
      <div className="min-w-0">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-on-surface-muted">
          {eyebrow}
        </div>
        <h2 className="mt-0.5 font-headline text-2xl font-bold uppercase tracking-wide text-on-surface sm:text-[30px] sm:leading-none">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1 max-w-2xl font-body text-xs text-on-surface-muted">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

interface StatusNoticeProps {
  variant: 'loading' | 'empty' | 'error' | 'success' | 'info';
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}

export function StatusNotice({
  variant,
  title,
  description,
  action,
  compact = false,
}: StatusNoticeProps) {
  const styles =
    variant === 'error'
      ? 'border-error/45 bg-intrepid-container/35 text-on-surface'
      : variant === 'success'
        ? 'border-success/45 bg-success/10 text-on-surface'
        : variant === 'info'
          ? 'border-primary/45 bg-primary/10 text-on-surface'
          : 'border-outline bg-surface-card text-on-surface';

  const Icon =
    variant === 'loading'
      ? Loader2
      : variant === 'error'
        ? AlertCircle
        : variant === 'success'
          ? CheckCircle2
          : variant === 'info'
            ? Info
            : Inbox;

  const iconClass =
    variant === 'error'
      ? 'text-error'
      : variant === 'success'
        ? 'text-success'
        : variant === 'info'
          ? 'text-primary'
          : variant === 'loading'
            ? 'text-primary animate-spin'
            : 'text-on-surface-muted';

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`rounded-sm border ${styles} ${
        compact ? 'px-3.5 py-2.5' : 'px-5 py-6'
      } flex flex-wrap items-center justify-between gap-3`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconClass}`} />
        <div className="min-w-0">
          <div className="font-mono text-xs font-bold uppercase tracking-wide text-on-surface">
            {title}
          </div>
          {description && (
            <p className="mt-0.5 font-body text-xs text-on-surface-muted">{description}</p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function LoadingSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading league data">
      <div className="h-36 w-full animate-pulse rounded-sm border border-outline bg-surface-card" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: count }).map((_, i) => (
          <div
            key={i}
            className="h-24 animate-pulse rounded-sm border border-outline bg-surface-card"
          />
        ))}
      </div>
    </div>
  );
}

export function TrendPill({
  trend,
  deltaPct,
}: {
  trend: MarketTrend;
  deltaPct?: number | null;
}) {
  const cls =
    trend === 'RISING'
      ? 'border-success/35 bg-success/10 text-emerald-300'
      : trend === 'FALLING'
        ? 'border-error/35 bg-error/10 text-red-300'
        : 'border-outline-strong bg-surface-secondary text-on-surface-muted';

  const Icon = trend === 'RISING' ? TrendingUp : trend === 'FALLING' ? TrendingDown : Minus;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider ${cls}`}
    >
      <Icon className="h-2.5 w-2.5" />
      <span>{trend}</span>
      {typeof deltaPct === 'number' && deltaPct !== 0 && (
        <span>({deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`})</span>
      )}
    </span>
  );
}

export function StatusPill({
  status,
  tone,
}: {
  status: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'accent' | 'gold';
}) {
  const resolved =
    tone ??
    (status === 'COMPLETED' || status === 'APPROVED' || status === 'SOLD' || status === 'LIVE'
      ? 'success'
      : status === 'POSTPONED' || status === 'MANUAL_OVERRIDE' || status === 'HELD'
        ? 'warning'
        : status === 'REJECTED' || status === 'WITHDRAWN'
          ? 'danger'
          : 'neutral');

  const cls =
    resolved === 'success'
      ? 'border-success/35 bg-success/10 text-emerald-300'
      : resolved === 'warning'
        ? 'border-amber-400/40 bg-amber-500/10 text-amber-300'
        : resolved === 'danger'
          ? 'border-error/40 bg-error/10 text-red-300'
          : resolved === 'gold'
            ? 'border-gold/40 bg-gold-container/60 text-gold'
            : resolved === 'accent'
              ? 'border-primary/45 bg-primary/15 text-primary'
              : 'border-outline-strong bg-surface-secondary text-on-surface-muted';

  return (
    <span
      className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider ${cls}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}
