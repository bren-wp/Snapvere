// Snapvere by Brendigo
/** Bound native work to one thumbnail and at most 16 pending requests by default. */
export function createPreviewRecoveryQueue(maxPending = 16) {
  let active = false;
  const waiting: Array<() => void> = [];
  function advance() {
    active = false;
    waiting.shift()?.();
  }
  return {
    run<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        if (signal.aborted) { reject(new Error("Preview cancelled")); return; }
        const start = () => {
          signal.removeEventListener("abort", cancelWaiting);
          if (signal.aborted) { reject(new Error("Preview cancelled")); advance(); return; }
          active = true;
          // Cancellation settles the caller immediately, but the native slot
          // remains reserved until the invocation actually finishes.
          const cancelActive = () => reject(new Error("Preview cancelled"));
          signal.addEventListener("abort", cancelActive, { once: true });
          void Promise.resolve().then(() => {
            // A card can disappear between admission and the first microtask.
            if (signal.aborted) throw new Error("Preview cancelled");
            return task();
          }).then(resolve, reject).finally(() => {
            signal.removeEventListener("abort", cancelActive);
            advance();
          });
        };
        const cancelWaiting = () => {
          const index = waiting.indexOf(start);
          if (index >= 0) waiting.splice(index, 1);
          reject(new Error("Preview cancelled"));
        };
        if (!active) start();
        else if (waiting.length >= maxPending) reject(new Error("Preview queue full"));
        else {
          waiting.push(start);
          signal.addEventListener("abort", cancelWaiting, { once: true });
        }
      });
    },
  };
}

export const previewRecoveryQueue = createPreviewRecoveryQueue();
