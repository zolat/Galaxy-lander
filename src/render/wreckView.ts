import { Container, SmoothGraphics } from 'pixi.js';
import { FEEL, RENDER } from '../core/feel';
import { PI } from '../core/maths';
import type { WreckModel } from '../game/wreck';
import { WRECK_SHAPES } from '../game/wreck';
import { THEME } from './theme';

/**
 * A wreck's pieces (game/wreck.ts), drawn only: a hull shard, a strut and a foot, in turn, each
 * one unit across and scaled by the piece's size. Built once; a frame places, turns and fades
 * them. Positions are the model's, relative to the camera's origin.
 */
export interface WreckView {
  readonly root: Container;
  update(w: WreckModel, alpha: number, ox: number, oy: number): void;
  destroy(): void;
}

/** One piece's drawing, `shape` of WRECK_SHAPES, about its own centre at one unit across. */
function drawPiece(shape: number): SmoothGraphics {
  const g = new SmoothGraphics();
  const line = { width: RENDER.landerOutlinePx, color: THEME.dark, pixelLine: true };
  switch (shape % WRECK_SHAPES) {
    case 0:
      // A shard of hull: half a disc.
      g.arc(0, 0, 0.5, 0, PI).closePath().fill(THEME.ink).stroke(line);
      break;
    case 1:
      // A strut.
      g.rect(-0.5, -0.12, 1, 0.24).fill(THEME.dim).stroke(line);
      break;
    default:
      // A foot.
      g.circle(0, 0, 0.4).fill(THEME.dim).stroke(line);
      break;
  }
  return g;
}

export function createWreckView(pieces: number): WreckView {
  const root = new Container({ label: 'wreck' });
  const views: SmoothGraphics[] = [];
  for (let i = 0; i < pieces; i += 1) {
    const g = drawPiece(i);
    g.visible = false;
    views.push(g);
    root.addChild(g);
  }
  return {
    root,
    update(w: WreckModel, alpha: number, ox: number, oy: number): void {
      const n = Math.min(w.count, views.length);
      for (let i = 0; i < views.length; i += 1) {
        const g = views[i];
        if (i >= n || alpha <= 0) {
          g.visible = false;
          continue;
        }
        const p = w.pieces[i];
        g.visible = true;
        g.position.set(p.x - ox, p.y - oy);
        g.rotation = p.angle;
        g.scale.set(p.size * FEEL.wreck.pieceU * 2);
        g.alpha = alpha;
      }
    },
    destroy(): void {
      root.destroy({ children: true, context: true });
    },
  };
}
