import { useState } from 'react';
import type { ImgHTMLAttributes } from 'react';
import { cn } from '../../utils/cn';

export interface LazyImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'loading' | 'src' | 'alt'> {
  src: string;
  alt: string;
  /** Tiny placeholder color shown (blurred) until the image loads. */
  placeholder?: string;
}

/** Lazy-loaded image with blur-up transition. Prefers WebP when a .webp sibling is given via `src`. */
export function LazyImage({ src, alt, placeholder = '#c7d2fe', className, style, onLoad, ...rest }: LazyImageProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
      style={{ backgroundColor: placeholder, ...style }}
      className={cn('transition duration-300', loaded ? 'blur-0 opacity-100' : 'opacity-70 blur-md', className)}
      {...rest}
    />
  );
}

export default LazyImage;
