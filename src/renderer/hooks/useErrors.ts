import { useState, useCallback } from 'react';
import { MAX_ERRORS, ERROR_DISMISS_MS } from '../lib/constants';

export interface ErrorEntry {
  id: string;
  msg: string;
}

export function useErrors() {
  const [errors, setErrors] = useState<ErrorEntry[]>([]);

  const pushError = useCallback((msg: string) => {
    const id = `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setErrors((prev) => {
      const next = [...prev, { id, msg }];
      return next.length > MAX_ERRORS ? next.slice(-MAX_ERRORS) : next;
    });
    setTimeout(() => {
      setErrors((prev) => prev.filter((e) => e.id !== id));
    }, ERROR_DISMISS_MS);
  }, []);

  const dismissError = useCallback((id: string) => {
    setErrors((prev) => prev.filter((e) => e.id !== id));
  }, []);

  return { errors, pushError, dismissError } as const;
}
