// The QR code of Receive from my phone (US-05a; ADR-0012 §5; 05 §4.3.1, §8.2 `QRCode`): drawn on
// the device, never by an external service. lean-qr's smallest build (`lean-qr/nano`, pinned in
// toolchain-lock.md) loads as a chunk of its own the first time a code shows, so the code's digits
// never wait for it. The modules become one SVG path, an attribute of the element (no `style=""`,
// no canvas, no data URL: CSP, 03 §7.3), which stays sharp at any size. Dark modules on a light
// square with a quiet zone of four modules, as cameras read best.
import { useEffect, useState } from 'preact/hooks';
import styles from './receive.module.css';

/** ISO 18004's quiet zone: four modules on every side. */
const QUIET = 4;

interface Drawn {
  readonly text: string;
  readonly size: number;
  /** One rectangle per run of dark modules on a line. */
  readonly path: string;
}

/** The dark modules of a `size`×`size` code as one path: a run per line, `M x y h n v 1 h -n z`. */
export function qrPath(size: number, dark: (x: number, y: number) => boolean): string {
  const parts: string[] = [];
  for (let y = 0; y < size; y += 1) {
    let x = 0;
    while (x < size) {
      if (!dark(x, y)) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < size && dark(x, y)) x += 1;
      const run = String(x - start);
      parts.push(`M${String(start)} ${String(y)}h${run}v1h-${run}z`);
    }
  }
  return parts.join('');
}

async function draw(text: string): Promise<Drawn> {
  const { generate, correction } = await import('lean-qr/nano');
  const code = generate(text, { minCorrectionLevel: correction.M });
  return { text, size: code.size, path: qrPath(code.size, (x, y) => code.get(x, y)) };
}

export interface QrCodeProps {
  /** What it encodes: the send page's address with the code (ADR-0012 §5). */
  readonly text: string;
  /** The caption that says what it does ("Or scan this code…"), its accessible name. */
  readonly labelledBy: string;
}

/**
 * The square: empty while lean-qr loads, then the code. A failed load or an address too long for
 * a code leaves it empty; the digits beside it still work.
 */
export function QrCode({ text, labelledBy }: QrCodeProps) {
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  useEffect(() => {
    let live = true;
    draw(text).then(
      (next) => {
        if (live) setDrawn(next);
      },
      () => {
        if (live) setDrawn(null);
      },
    );
    return () => {
      live = false;
    };
  }, [text]);
  const shown = drawn !== null && drawn.text === text ? drawn : null;
  const box = shown === null ? 0 : shown.size + 2 * QUIET;
  return (
    <div class={styles.qr}>
      {shown !== null && (
        <svg
          class={styles.qrImage}
          viewBox={`${String(-QUIET)} ${String(-QUIET)} ${String(box)} ${String(box)}`}
          role="img"
          aria-labelledby={labelledBy}
          shape-rendering="crispEdges"
          data-modules={shown.size}
        >
          <path class={styles.qrModules} d={shown.path} />
        </svg>
      )}
    </div>
  );
}
