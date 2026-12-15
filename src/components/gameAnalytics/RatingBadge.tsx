import type { MatchPlayerRating, RatingCategory } from '../../types/gameAnalytics';

interface RatingBadgeProps {
  score: number | null;
  category: RatingCategory;
  ratingObj?: MatchPlayerRating;
  compact?: boolean;
}

export function getRatingColors(category: RatingCategory): {
  badge: string;
  text: string;
} {
  switch (category) {
    case 'Elite':
      return {
        badge: 'border-gold/60 bg-gold/15 text-gold',
        text: 'text-gold',
      };
    case 'Excellent':
      return {
        badge: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300',
        text: 'text-emerald-300',
      };
    case 'Good':
      return {
        badge: 'border-sky-400/50 bg-sky-500/15 text-sky-300',
        text: 'text-sky-300',
      };
    case 'Average':
      return {
        badge: 'border-zinc-400/40 bg-zinc-500/15 text-zinc-200',
        text: 'text-zinc-200',
      };
    case 'Needs Improvement':
      return {
        badge: 'border-red-400/50 bg-red-500/15 text-red-300',
        text: 'text-red-300',
      };
    case 'Pending':
    default:
      return {
        badge: 'border-outline-strong bg-white/[0.04] text-on-surface-muted',
        text: 'text-on-surface-muted',
      };
  }
}

export function RatingBadge({ score, category, ratingObj, compact = false }: RatingBadgeProps) {
  const colors = getRatingColors(category);

  const tooltipLines: string[] = [];
  if (score !== null) {
    tooltipLines.push(`Rating: ${score.toFixed(1)}/10 (${category})`);
  } else {
    tooltipLines.push('PENDING RATING — Insufficient telemetry for rated calculation');
  }
  if (ratingObj) {
    tooltipLines.push(
      `Model ${ratingObj.algorithmVersion} • Telemetry coverage: ${ratingObj.activeWeightPct}%`
    );
    if (ratingObj.isOverridden) {
      tooltipLines.push(
        `Admin Override (Calculated: ${
          ratingObj.calculatedScore !== null ? ratingObj.calculatedScore.toFixed(1) : 'N/A'
        }) — Reason: ${ratingObj.overrideReason}`
      );
    }
  }
  const titleText = tooltipLines.join(' | ');

  if (score === null) {
    return (
      <span
        title={titleText}
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${colors.badge}`}
      >
        {compact ? 'PENDING' : 'PENDING RATING'}
      </span>
    );
  }

  return (
    <span
      title={titleText}
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${colors.badge}`}
    >
      <span>{score.toFixed(1)}</span>
      {!compact && (
        <span className="text-[9px] font-semibold uppercase opacity-85">
          {category === 'Needs Improvement' ? 'LOW' : category}
        </span>
      )}
      {ratingObj?.isOverridden && (
        <span
          className="rounded bg-amber-500/30 px-1 text-[9px] font-bold text-amber-200"
          title={`Overridden: ${ratingObj.overrideReason}`}
        >
          OVR
        </span>
      )}
    </span>
  );
}
