import { AnimatePresence, motion } from 'motion/react';
import { STARTING_PURSE, formatINR } from '../data/defaultState';

interface ResetDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ResetDialog({ open, onCancel, onConfirm }: ResetDialogProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-surface/80 backdrop-blur-[2px] p-gutter-md"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="reset-dialog-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="bg-surface-card text-on-surface border border-outline-strong rounded-sm p-gutter-lg max-w-md w-full shadow-2xl"
          >
            <header className="border-b border-outline pb-gutter-sm mb-gutter-md">
              <h2 id="reset-dialog-title" className="font-headline text-headline-md uppercase text-on-surface">
                Reset Official Auction?
              </h2>
            </header>
            <div className="mb-gutter-lg">
              <p className="font-body text-body-md text-on-surface-muted">
                This will clear all bids and purchase history, restore the official 8-player pool, reset Team Ajay and Team Arpit to{' '}
                {formatINR(STARTING_PURSE)} each, and restart the auction. You can still Undo immediately after if needed.
              </p>
            </div>
            <footer className="flex items-center justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={onCancel}
                className="px-gutter-md py-gutter-sm bg-surface-elevated text-on-surface border border-outline-strong rounded-sm font-label text-label-lg uppercase hover:border-primary transition-colors duration-state-change"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="px-gutter-md py-gutter-sm bg-secondary text-on-secondary rounded-sm font-label text-label-lg uppercase hover:opacity-90 transition-opacity duration-state-change"
              >
                Confirm Reset
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
