import { useState } from 'react';

export interface HeaderRefresh {
  disabled: boolean;
  refreshing: boolean;
  onClick: () => void;
}

// Keep each button's progress above the page so it survives navigation.
export function useHeaderRefresh(refresh: () => Promise<void>, disabled: boolean): HeaderRefresh {
  const [pending, setPending] = useState(0);

  async function onClick() {
    setPending(count => count + 1);
    try {
      await refresh();
    } finally {
      setPending(count => count - 1);
    }
  }

  return { disabled, refreshing: pending > 0, onClick };
}
