// Small visual effects. All of them are skipped when the user prefers reduced motion.

const CONFETTI_COLORS = ['#c9a478', '#7a5948', '#e3ccba', '#4a3427', '#e8b04b'];

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function confetti(origin, pieces = 48) {
  if (prefersReducedMotion() || !origin.animate) return;
  const box = origin.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);

  const runs = Array.from({ length: pieces }, (_, i) => {
    const piece = document.createElement('i');
    piece.style.left = `${box.left + box.width / 2}px`;
    piece.style.top = `${box.top + box.height / 2}px`;
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    layer.append(piece);

    const x = (Math.random() - 0.5) * Math.min(window.innerWidth, 460);
    const up = -80 - Math.random() * 180;
    const spin = (Math.random() - 0.5) * 900;
    return piece.animate([
      { transform: 'translate(0, 0) rotate(0)', opacity: 1, easing: 'cubic-bezier(0.1, 0.8, 0.4, 1)' },
      { transform: `translate(${x * 0.8}px, ${up}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.35, easing: 'ease-in' },
      { transform: `translate(${x}px, ${up + 460}px) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: 1600 + Math.random() * 900, fill: 'forwards' }).finished;
  });
  Promise.allSettled(runs).then(() => layer.remove());
}
