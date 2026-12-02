import type { CDPSession, Page } from '@playwright/test';

/** One finger: its id and where it is, in CSS px. */
export interface Finger {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/**
 * Fingers on the screen through Chrome's own touch input (the DevTools protocol), so the page
 * sees real touches and pointer events. `set` names every finger that should be down: those
 * missing are lifted (a touchEnd naming them), new ones land (a touchStart) and the rest move.
 */
export class Fingers {
  private readonly down = new Map<number, Finger>();

  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page));
  }

  async set(fingers: readonly Finger[]): Promise<void> {
    const wanted = new Map(fingers.map((f) => [f.id, f]));
    const lifted = [...this.down.values()].filter((f) => !wanted.has(f.id));
    if (lifted.length > 0) {
      await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: lifted });
      for (const f of lifted) this.down.delete(f.id);
    }
    if (fingers.length === 0) return;
    const landing = fingers.some((f) => !this.down.has(f.id));
    const moved = fingers.some((f) => {
      const was = this.down.get(f.id);
      return was !== undefined && (was.x !== f.x || was.y !== f.y);
    });
    if (landing || moved) {
      await this.cdp.send('Input.dispatchTouchEvent', {
        type: landing ? 'touchStart' : 'touchMove',
        touchPoints: [...fingers],
      });
    }
    for (const f of fingers) this.down.set(f.id, f);
  }

  /** Every finger off. */
  async lift(): Promise<void> {
    await this.set([]);
  }
}
