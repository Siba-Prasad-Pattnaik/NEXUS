import { cn } from '../../utils/cn';
import { LazyImage } from './LazyImage';

export interface AvatarProps {
  name: string;
  src?: string;
  size?: number;
  className?: string;
}

export function Avatar({ name, src, size = 36, className }: AvatarProps) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');
  const box = { width: size, height: size };
  if (src) {
    return <LazyImage src={src} alt={name} width={size} height={size} style={box} className={cn('rounded-full object-cover', className)} />;
  }
  return (
    <span
      role="img"
      aria-label={name}
      style={box}
      className={cn('inline-flex items-center justify-center rounded-full bg-indigo-700 text-xs font-semibold text-white', className)}
    >
      {initials}
    </span>
  );
}

export default Avatar;
