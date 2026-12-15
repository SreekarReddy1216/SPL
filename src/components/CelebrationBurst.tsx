import { motion } from 'motion/react';

interface CelebrationBurstProps {
  accentColor: string;
  count?: number;
}

const PARTICLES = [
  { angle: -165, distance: 155, size: 8, delay: 0.02, shape: 'rect' },
  { angle: -145, distance: 185, size: 10, delay: 0.04, shape: 'diamond' },
  { angle: -125, distance: 145, size: 7, delay: 0.01, shape: 'rect' },
  { angle: -105, distance: 195, size: 9, delay: 0.05, shape: 'circle' },
  { angle: -85, distance: 170, size: 11, delay: 0.03, shape: 'rect' },
  { angle: -65, distance: 200, size: 8, delay: 0.02, shape: 'diamond' },
  { angle: -45, distance: 160, size: 10, delay: 0.06, shape: 'rect' },
  { angle: -25, distance: 185, size: 7, delay: 0.01, shape: 'circle' },
  { angle: -10, distance: 150, size: 9, delay: 0.04, shape: 'diamond' },
  { angle: 12, distance: 175, size: 8, delay: 0.05, shape: 'rect' },
  { angle: 30, distance: 155, size: 10, delay: 0.02, shape: 'circle' },
  { angle: 50, distance: 190, size: 8, delay: 0.03, shape: 'diamond' },
  { angle: 75, distance: 150, size: 9, delay: 0.06, shape: 'rect' },
  { angle: 105, distance: 170, size: 7, delay: 0.02, shape: 'circle' },
  { angle: 130, distance: 190, size: 10, delay: 0.04, shape: 'diamond' },
  { angle: 150, distance: 160, size: 8, delay: 0.01, shape: 'rect' },
  { angle: 170, distance: 180, size: 9, delay: 0.05, shape: 'circle' },
  { angle: -155, distance: 125, size: 6, delay: 0.08, shape: 'circle' },
  { angle: -95, distance: 130, size: 7, delay: 0.09, shape: 'diamond' },
  { angle: -35, distance: 120, size: 6, delay: 0.07, shape: 'rect' },
  { angle: 40, distance: 130, size: 7, delay: 0.08, shape: 'rect' },
  { angle: 140, distance: 125, size: 6, delay: 0.09, shape: 'circle' },
] as const;

export function CelebrationBurst({ accentColor, count = PARTICLES.length }: CelebrationBurstProps) {
  const palette = [accentColor, '#E5B84B', '#22C55E', '#FFFFFF'];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center"
    >
      {/* Expanding shockwave ring */}
      <motion.div
        initial={{ scale: 0.35, opacity: 0.7 }}
        animate={{ scale: 2.3, opacity: 0 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className="absolute w-36 h-36 rounded-full border-2"
        style={{ borderColor: accentColor }}
      />

      {PARTICLES.slice(0, count).map((p, idx) => {
        const rad = (p.angle * Math.PI) / 180;
        const x = Math.cos(rad) * p.distance;
        const y = Math.sin(rad) * p.distance;
        const color = palette[idx % palette.length];

        return (
          <motion.span
            key={idx}
            initial={{ x: 0, y: 0, scale: 0, opacity: 1, rotate: 0 }}
            animate={{
              x,
              y: y + 26,
              scale: [0, 1.15, 0.9, 0],
              opacity: [1, 1, 0.85, 0],
              rotate: idx % 2 === 0 ? 180 : -180,
            }}
            transition={{
              duration: 0.95,
              delay: p.delay,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="absolute block"
            style={{
              width: p.size,
              height: p.shape === 'rect' ? p.size * 1.6 : p.size,
              backgroundColor: color,
              borderRadius: p.shape === 'circle' ? '9999px' : '1px',
            }}
          />
        );
      })}
    </div>
  );
}
