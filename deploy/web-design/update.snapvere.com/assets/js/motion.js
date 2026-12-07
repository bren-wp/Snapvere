/* Snapvere by Brendigo — progressive, reduced-motion-aware section reveals. */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.classList.add('motion-enter'); observer.unobserve(entry.target);
    }
  }, {threshold: 0.12});
  document.querySelectorAll('.feature-story,.r8-cloud,.r8-package,.r8-faq details,.share-intro,.share-card,.updates-hero,.updates-card,.legal h2,.cloud-main > section,.footer-grid,.r8-section > h2').forEach(el => observer.observe(el));
})();
