// Snapvere by Brendigo
// https://snapvere.com
// https://brendigo.com
//
// Modul: Usklađivanje prikaza galerije s trajnom revizijom baze.

type GalleryReconciliationOptions = Readonly<{
  readRevision: () => Promise<string | null>;
  loadedRevision: () => string | null;
  requestGeneration: () => number;
  refresh: () => Promise<void>;
  needsRefresh: () => boolean;
}>;

/**
 * Fokus prozora i periodična provjera ne smiju pokrenuti paralelne upite.
 * Zakašnjeli odgovor ne smije osvježiti noviji filtar ili zatvoreni prozor.
 * Nakon privremene pogreške sljedeća provjera ponovno pokušava usklađivanje.
 */
export function createGalleryReconciler(options: GalleryReconciliationOptions) {
  let active = true;
  let checking = false;

  return {
    async check(): Promise<void> {
      if (!active || checking) return;
      checking = true;
      const generation = options.requestGeneration();
      try {
        const revision = await options.readRevision();
        if (!active || generation !== options.requestGeneration()) return;
        if (options.needsRefresh() || revision === null || revision !== options.loadedRevision()) {
          await options.refresh();
        }
      } catch {
        // Privremena pogreška ne smije prekinuti buduće provjere.
      } finally {
        checking = false;
      }
    },
    dispose(): void {
      active = false;
    },
  };
}
