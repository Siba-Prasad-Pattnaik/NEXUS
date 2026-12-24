import { forwardRef, useId } from 'react';
import type { InputHTMLAttributes } from 'react';
import { cn } from '../../utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hideLabel?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hideLabel, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const inputId = id ?? auto;
  const errId = `${inputId}-err`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className={cn('text-sm font-medium text-slate-800 dark:text-slate-200', hideLabel && 'sr-only')}>
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errId : undefined}
        className={cn(
          'min-h-[44px] rounded-lg border border-slate-400 bg-white px-3 text-base text-slate-900 dark:bg-slate-900 dark:text-slate-100',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600',
          error && 'border-red-700',
          className,
        )}
        {...rest}
      />
      {error ? (
        <p id={errId} role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
});

export default Input;
