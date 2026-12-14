import { useEffect, useState } from 'react';
import { getPhotoObjectPositionClass } from '../config/tournamentConfig';

interface ResilientImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  loading?: 'eager' | 'lazy';
}

export function ResilientImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  loading = 'eager',
}: ResilientImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    const initials = (fallbackLabel || alt || 'SP')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');

    return (
      <div
        role="img"
        aria-label={alt}
        className={`bg-surface-elevated flex items-center justify-center font-headline uppercase text-on-surface tracking-wider select-none ${className}`}
      >
        <span>{initials || 'SP'}</span>
      </div>
    );
  }

  const posClass = className.includes('object-cover') ? getPhotoObjectPositionClass(src) : '';

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${posClass}`.trim()}
    />
  );
}
