import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  hue: 'gold' | 'violet';
}

/**
 * Lightweight twinkling starfield drawn behind the Starlight Guardians stage.
 * Adapts brightness automatically when the host switches between dark and light themes.
 */
const StarfieldCanvas = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let stars: Star[] = [];
    let rafId = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = parent.clientWidth;
      const height = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      stars = Array.from({ length: 30 }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: Math.random() * 1.4 + 0.5,
        phase: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.025 + 0.01,
        hue: Math.random() > 0.45 ? 'gold' : 'violet',
      }));
    };

    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width > 0 && height > 0) {
        ctx.clearRect(0, 0, width, height);
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        for (const star of stars) {
          star.phase += star.speed;
          const alpha = (0.26 + 0.54 * (0.5 + 0.5 * Math.sin(star.phase))) * (isLight ? 0.5 : 0.9);
          ctx.beginPath();
          ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
          ctx.fillStyle = star.hue === 'gold'
            ? `rgba(251, 191, 36, ${alpha})`
            : `rgba(192, 132, 252, ${alpha})`;
          ctx.fill();
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    resize();
    rafId = window.requestAnimationFrame(draw);

    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    if (observer && canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }
    window.addEventListener('resize', resize);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="sponsors-starfield-canvas" aria-hidden="true" />;
};

export default StarfieldCanvas;
