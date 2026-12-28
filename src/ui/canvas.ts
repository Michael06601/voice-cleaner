/** Matches the drawing buffer to the element's size and screen density. Null while it is hidden. */
export function fit(canvas: HTMLCanvasElement): { g: CanvasRenderingContext2D; width: number; height: number } | null {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const g = canvas.getContext('2d');
  if (!g || !width || !height) return null;
  const density = Math.min(window.devicePixelRatio || 1, 3);
  const w = Math.round(width * density);
  const h = Math.round(height * density);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  g.setTransform(density, 0, 0, density, 0, 0);
  g.clearRect(0, 0, width, height);
  return { g, width, height };
}

export function bar(g: CanvasRenderingContext2D, x: number, middle: number, width: number, height: number): void {
  g.beginPath();
  g.roundRect(x, middle - height / 2, width, height, width / 2);
  g.fill();
}

const dark = window.matchMedia('(prefers-color-scheme: dark)');

/** Canvas colours come from CSS, so a theme change needs a repaint as well as a resize does. */
export function repaintWhenNeeded(canvas: HTMLCanvasElement, draw: () => void): void {
  new ResizeObserver(draw).observe(canvas);
  dark.addEventListener('change', () => requestAnimationFrame(draw));
}
