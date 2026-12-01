// Snapvere by Brendigo
/** Ograniči native obradu na jednu minijaturu i najviše 16 čekajućih zahtjeva. */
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
          // Sinkrone greške i odbijeni IPC pozivi ne smiju zaustaviti red.
          void Promise.resolve().then(task).then(resolve, reject).finally(advance);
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
