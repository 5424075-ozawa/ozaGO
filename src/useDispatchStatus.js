import { useEffect, useState } from 'react';

export function useDispatchStatus(path) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer;

    async function refresh() {
      try {
        const response = await fetch(path, { signal: controller.signal });
        if (!response.ok) throw new Error('Dispatch status unavailable');
        const data = await response.json();
        if (!controller.signal.aborted) {
          setStatus(data);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 500);
      }
    }

    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path]);

  return { status, error, setStatus };
}
