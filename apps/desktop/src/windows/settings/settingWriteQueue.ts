// Snapvere by Brendigo
// Serialize native setting writes without disabling interactive controls.
// Coalesce only adjacent pending writes to the same key; preserve the order
// between dependent preferences (for example format before frame rate).
type Value = string | number | boolean;
type Waiter = { resolve: () => void; reject: (error: unknown) => void };
type Entry = { key: string; value: Value; waiters: Waiter[] };

export function createSettingWriteQueue(write: (key: string, value: Value) => Promise<void>) {
  const pending: Entry[] = [];
  let running = false;
  const idleWaiters: (() => void)[] = [];

  async function drain() {
    running = true;
    try {
      while (pending.length) {
        const entry = pending.shift()!;
        try {
          await write(entry.key, entry.value);
          for (const waiter of entry.waiters) waiter.resolve();
        } catch (error) {
          for (const waiter of entry.waiters) waiter.reject(error);
        }
      }
    } finally {
      running = false;
      for (const resolve of idleWaiters.splice(0)) resolve();
    }
  }

  return {
    enqueue(key: string, value: Value): Promise<void> {
      const result = new Promise<void>((resolve, reject) => {
        const last = pending[pending.length - 1];
        if (last?.key === key) {
          last.value = value;
          last.waiters.push({ resolve, reject });
        } else {
          pending.push({ key, value, waiters: [{ resolve, reject }] });
        }
      });
      if (!running) void drain();
      return result;
    },
    idle(): Promise<void> {
      if (!running) return Promise.resolve();
      return new Promise<void>(resolve => idleWaiters.push(resolve));
    },
  };
}
