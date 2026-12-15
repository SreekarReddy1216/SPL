import { useRef, useState, type ChangeEvent } from 'react';
import { UPLOADED_PHOTOS } from '../config/tournamentConfig';
import { ResilientImage } from './ResilientImage';

interface PhotoPickerProps {
  value: string;
  onChange: (nextSrc: string) => void;
  label?: string;
  fallbackLabel?: string;
  showPresetGallery?: boolean;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp)$/i;

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxDim = 360;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        // Preserve PNG transparency if PNG, otherwise compact JPEG/WebP
        const outputMime =
          file.type === 'image/png'
            ? 'image/png'
            : file.type === 'image/webp'
              ? 'image/webp'
              : 'image/jpeg';
        resolve(canvas.toDataURL(outputMime, 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export function PhotoPicker({
  value,
  onChange,
  label = 'Player Photo',
  fallbackLabel,
  showPresetGallery = false,
}: PhotoPickerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    if (!ALLOWED_TYPES.has(file.type) && !ALLOWED_EXT_RE.test(file.name)) {
      setUploadError('Please upload a JPG, PNG, or WebP image.');
      e.target.value = '';
      return;
    }

    try {
      const dataUrl = await resizeImageToDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="flex flex-col gap-gutter-sm">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <span className="font-label text-label-sm uppercase text-on-surface-muted">{label}</span>
        <div className="flex items-center gap-gutter-xs">
          {value && (
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                onChange('');
              }}
              className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface-muted hover:text-on-surface hover:border-secondary transition-colors duration-state-change whitespace-nowrap"
            >
              <span>Initials Placeholder</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs bg-surface-elevated border border-outline-strong rounded-sm font-label text-label-sm uppercase text-on-surface hover:border-primary transition-colors duration-state-change whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-body-md">upload</span>
            <span>Upload JPG / PNG / WebP</span>
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload custom photo (JPG, PNG, or WebP)"
        />
      </div>

      {uploadError && (
        <p role="alert" className="text-error font-label text-label-sm uppercase">
          {uploadError}
        </p>
      )}

      <div className="flex items-center gap-gutter-md bg-surface border border-outline rounded-sm p-gutter-sm">
        <ResilientImage
          src={value}
          alt={fallbackLabel || 'Selected preview'}
          fallbackLabel={fallbackLabel}
          className="w-16 h-16 rounded-sm object-cover border border-primary shrink-0 text-headline-md"
        />
        <div className="min-w-0">
          <span className="block font-label text-label-sm uppercase text-on-surface">
            {value ? 'Assigned Portrait' : 'Initials Placeholder Active'}
          </span>
          <span className="block font-body text-body-md text-on-surface-muted">
            Supports JPG, PNG, and WebP. Saved automatically in your browser.
          </span>
        </div>
      </div>

      {showPresetGallery && (
        <div className="grid grid-cols-5 gap-gutter-xs">
          {UPLOADED_PHOTOS.map((photo) => {
            const selected = value === photo.src;
            return (
              <button
                key={photo.id}
                type="button"
                onClick={() => onChange(photo.src)}
                className={`group flex flex-col items-center gap-1 p-1 rounded-sm border transition-colors duration-state-change ${
                  selected
                    ? 'border-primary bg-primary-container'
                    : 'border-outline bg-surface hover:border-outline-strong'
                }`}
              >
                <ResilientImage
                  src={photo.src}
                  alt={photo.label}
                  className="w-full aspect-square rounded-sm object-cover"
                />
                <span
                  className={`font-label text-label-sm uppercase truncate w-full text-center ${
                    selected ? 'text-on-primary-container' : 'text-on-surface-muted group-hover:text-on-surface'
                  }`}
                >
                  {photo.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
