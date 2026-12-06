// Snapvere by Brendigo
// Native fullscreen is a property of the shared window, not of a React mount.
// Serialize writes and release only the session that still owns fullscreen.
export function createViewerFullscreenController(write: (on: boolean) => Promise<void>) {
  let tail: Promise<unknown> = Promise.resolve();
  let owner: symbol | null = null;
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation);
    tail = result.catch(() => undefined);
    return result;
  }
  return {
    open() {
      const token = Symbol("viewer");
      let closed = false;
      return {
        set(on: boolean): Promise<boolean> {
          return enqueue(async () => {
            if (closed) return false;
            if (on) {
              await write(true);
              owner = token;
            } else if (owner === token) {
              await write(false);
              owner = null;
            }
            return !closed;
          });
        },
        close(): Promise<void> {
          closed = true;
          return enqueue(async () => {
            if (owner !== token) return;
            await write(false);
            owner = null;
          });
        },
      };
    },
  };
}
