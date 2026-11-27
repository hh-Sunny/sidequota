// Launcher icon (DESIGN section 15, option B): the original app icon with a small quota badge,
// composed locally with macOS tools only (JXA + iconutil). Nothing is bundled or downloaded.
// Any failure returns false and the caller falls back to the plain icon / name-only distinction.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// argv: [appPath, iconsetDir, badge("1"|"0")]
export const ICON_JXA = String.raw`
ObjC.import('AppKit');
function run(argv) {
  const appPath = argv[0], iconset = argv[1], badge = argv[2] === '1';
  const src = $.NSWorkspace.sharedWorkspace.iconForFile(appPath);
  if (!src) throw new Error('no icon');
  const sizes = [[16, 1], [16, 2], [32, 1], [32, 2], [128, 1], [128, 2], [256, 1], [256, 2], [512, 1], [512, 2]];
  const green = $.NSColor.colorWithSRGBRedGreenBlueAlpha(0x3d / 255, 0x6b / 255, 0x52 / 255, 1);
  const white = $.NSColor.whiteColor;
  const oval = (cx, cy, r) => $.NSBezierPath.bezierPathWithOvalInRect($.NSMakeRect(cx - r, cy - r, r * 2, r * 2));
  for (const [pt, scale] of sizes) {
    const px = pt * scale;
    const rep = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
      null, px, px, 8, 4, true, false, 'NSDeviceRGBColorSpace', 0, 0);
    rep.size = $.NSMakeSize(px, px);
    const ctx = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(rep);
    $.NSGraphicsContext.saveGraphicsState;
    $.NSGraphicsContext.setCurrentContext(ctx);
    ctx.imageInterpolation = $.NSImageInterpolationHigh;
    src.drawInRectFromRectOperationFraction($.NSMakeRect(0, 0, px, px), $.NSZeroRect, $.NSCompositingOperationSourceOver, 1.0);
    // Badge at the bottom-right: centre (78%, 78%) from the top-left = (0.78, 0.22) in AppKit coordinates.
    if (badge && px > 16) {
      const cx = px * 0.78, cy = px * 0.22;
      if (px <= 32) {
        const r = px * 0.15;
        white.setFill; oval(cx, cy, r + Math.max(1, px * 0.04)).fill;
        green.setFill; oval(cx, cy, r).fill;
      } else {
        const r = px * 0.19;
        white.setFill; oval(cx, cy, r + px * 0.06 / 2).fill;
        green.setFill; oval(cx, cy, r).fill;
        const ring = $.NSBezierPath.bezierPath;
        ring.appendBezierPathWithArcWithCenterRadiusStartAngleEndAngleClockwise($.NSMakePoint(cx, cy), r * 0.55, 90, 360, false);
        ring.lineWidth = r * 0.22;
        ring.lineCapStyle = $.NSLineCapStyleRound;
        white.setStroke; ring.stroke;
      }
    }
    $.NSGraphicsContext.restoreGraphicsState;
    const data = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $());
    const name = 'icon_' + pt + 'x' + pt + (scale === 2 ? '@2x' : '') + '.png';
    if (!data.writeToFileAtomically(iconset + '/' + name, true)) throw new Error('write failed');
  }
  return 'ok';
}
`;

// Writes outIcns. Returns true on success, false on any failure (never throws).
export function makeLauncherIcon({ appPath, outIcns, badge = true, run = spawnSync, tmpRoot = os.tmpdir() }) {
  let dir = null;
  try {
    dir = fs.mkdtempSync(path.join(tmpRoot, 'sidequota-icon-'));
    const iconset = path.join(dir, 'AppIcon.iconset');
    fs.mkdirSync(iconset);
    const r = run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', ICON_JXA, appPath, iconset, badge ? '1' : '0'], { encoding: 'utf8', timeout: 30000 });
    if (r.error || r.status !== 0) return false;
    const c = run('/usr/bin/iconutil', ['-c', 'icns', iconset, '-o', outIcns], { encoding: 'utf8', timeout: 30000 });
    if (c.error || c.status !== 0) return false;
    return fs.existsSync(outIcns) && fs.statSync(outIcns).size > 0;
  } catch {
    return false;
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

// Option A fallback: copy the original .icns named by CFBundleIconFile (older apps).
export function copyPlainIcon({ appPath, outIcns, run = spawnSync }) {
  try {
    const r = run('/usr/bin/defaults', ['read', path.join(appPath, 'Contents', 'Info'), 'CFBundleIconFile'], { encoding: 'utf8' });
    let icon = r.status === 0 ? String(r.stdout).trim() : '';
    if (!icon) return false;
    if (!icon.endsWith('.icns')) icon += '.icns';
    const src = path.join(appPath, 'Contents', 'Resources', path.basename(icon));
    if (!fs.existsSync(src)) return false;
    fs.copyFileSync(src, outIcns);
    return true;
  } catch {
    return false;
  }
}
