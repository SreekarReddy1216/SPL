import { motion } from 'motion/react';
import { AuctionAnalytics } from '../components/AuctionAnalytics';
import type { AuctionState, ScreenRoute } from '../types/auction';

interface AnalyticsPageProps {
  state: AuctionState;
  onNavigate: (route: ScreenRoute) => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function AnalyticsPage({ state, onNavigate, onNotify }: AnalyticsPageProps) {
  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md lg:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <span className="font-label text-label-sm uppercase tracking-widest text-primary">
            Broadcast Data Hub
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg uppercase text-on-surface leading-none">
            Tournament Analytics
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <motion.button
            type="button"
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('arena')}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm bg-primary text-on-primary rounded-sm font-label text-label-sm uppercase tracking-wider"
          >
            <span className="material-symbols-outlined text-body-lg">gavel</span>
            <span>Live Arena</span>
          </motion.button>
          <motion.button
            type="button"
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('results')}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm bg-surface-card border border-outline-strong text-on-surface rounded-sm font-label text-label-sm uppercase tracking-wider hover:border-primary"
          >
            <span className="material-symbols-outlined text-body-lg">emoji_events</span>
            <span>Final Results</span>
          </motion.button>
        </div>
      </div>

      <AuctionAnalytics state={state} onNotify={onNotify} />
    </main>
  );
}
