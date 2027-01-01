import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';

export interface FireworksHandle {
  burst: (x: number, y: number, count?: number) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  age: number;
  shape: 'circle' | 'diamond';
}

const PALETTE = ['#fbbf24', '#f59e0b', '#fb7185', '#a855f7', '#38bdf8', '#fde68a', '#f472b6'];

/**
 * Full-viewport non-interactive canvas that emits golden/aurora starlight bursts
 * wherever the user clicks inside the announcement dialog.
 */
const FireworksLayer = forwardRef<FireworksHandle>((_, ref) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };

    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const next: Particle[] = [];

      for (const p of particlesRef.current) {
        p.age += 1;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        p.vx *= 0.985;
        p.alpha = Math.max(0, 1 - p.age / p.life);
        if (p.alpha <= 0) continue;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        if (p.shape === 'diamond') {
          ctx.rotate(Math.PI / 4);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        next.push(p);
      }

      particlesRef.current = next;
      rafRef.current = next.length > 0 ? window.requestAnimationFrame(tick) : 0;
    };

    resize();
    window.addEventListener('resize', resize);

    const startLoop = () => {
      if (!rafRef.current) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    // Stash loop starter on the element so imperative burst can wake it up lazily.
    (canvas as HTMLCanvasElement & { __startBurstLoop?: () => void }).__startBurstLoop = startLoop;

    return () => {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
      }
      window.removeEventListener('resize', resize);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    burst: (x: number, y: number, count = 42) => {
      const canvas = canvasRef.current as (HTMLCanvasElement & { __startBurstLoop?: () => void }) | null;
      if (!canvas) return;
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 6.5 + 2.2;
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2.6,
          size: Math.random() * 4.5 + 2.5,
          color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
          alpha: 1,
          life: Math.random() * 28 + 38,
          age: 0,
          shape: Math.random() > 0.45 ? 'circle' : 'diamond',
        });
      }
      canvas.__startBurstLoop?.();
    },
  }));

  return <canvas ref={canvasRef} className="sponsors-fireworks-canvas" aria-hidden="true" />;
});

FireworksLayer.displayName = 'FireworksLayer';

export default FireworksLayer;
