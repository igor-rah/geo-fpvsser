import * as THREE from 'three';

export interface BuildingTextureSet {
  residentialFacade: THREE.CanvasTexture;
  industrialFacade: THREE.CanvasTexture;
  bunkerFacade: THREE.CanvasTexture;
  darkRoof: THREE.CanvasTexture;
  damagedFacade: THREE.CanvasTexture;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates procedural Canvas textures for building facades (windows, corrugated metal,
 * reinforced concrete) and weathered dark roofs.
 */
export function createBuildingTextures(): BuildingTextureSet {
  // 1. Residential facade with window grid & floor ledges
  const residentialFacade = makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#8b929a';
      ctx.fillRect(0, 0, w, h);

      // Subtle concrete plaster speckle
      for (let i = 0; i < 240; i++) {
        const x = (i * 47) % w;
        const y = (i * 83) % h;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect(x, y, 3, 3);
      }

      // Floor divider lines & windows
      const rows = 4;
      const cols = 4;
      const cellW = w / cols;
      const cellH = h / rows;

      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = 'rgba(30,36,44,0.35)';
        ctx.fillRect(0, r * cellH, w, 2);

        for (let c = 0; c < cols; c++) {
          const wx = c * cellW + 6;
          const wy = r * cellH + 7;
          const ww = cellW - 12;
          const wh = cellH - 13;
          const lit = (r * 7 + c * 13) % 5 === 0;
          ctx.fillStyle = lit ? '#b8a97c' : '#25313f';
          ctx.fillRect(wx, wy, ww, wh);
          ctx.strokeStyle = '#535c66';
          ctx.lineWidth = 1;
          ctx.strokeRect(wx, wy, ww, wh);
        }
      }
    },
    0.08,
    0.08
  );

  // 2. Corrugated sheet metal for hangars / warehouses / industrial buildings
  const industrialFacade = makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#6c757d';
      ctx.fillRect(0, 0, w, h);

      for (let x = 0; x < w; x += 6) {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x, 0, 2, h);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + 3, 0, 2, h);
      }

      // Horizontal structural seam + upper clerestory vents
      ctx.fillStyle = '#3d454d';
      ctx.fillRect(0, h * 0.5, w, 3);
      for (let x = 10; x < w; x += 32) {
        ctx.fillStyle = '#20262c';
        ctx.fillRect(x, 12, 18, 8);
      }
    },
    0.1,
    0.1
  );

  // 3. Reinforced concrete for military / bunkers
  const bunkerFacade = makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#5d635c';
      ctx.fillRect(0, 0, w, h);

      // Poured concrete panel grid
      ctx.strokeStyle = 'rgba(25,28,25,0.45)';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let x = 0; x < w; x += 42) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      // Tie-rod dots & blast slits
      ctx.fillStyle = '#262b26';
      ctx.fillRect(24, 14, 24, 6);
      ctx.fillRect(82, 78, 24, 6);
    },
    0.09,
    0.09
  );

  // 4. Neutral-light gravel/seam roof texture so material color tint matches satellite roof colors
  const darkRoof = makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#c8cdd3';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const x = (i * 37) % w;
        const y = (i * 61) % h;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';
        ctx.fillRect(x, y, 4, 4);
      }
      // Subtle roof seam lines
      ctx.strokeStyle = 'rgba(40,46,54,0.22)';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    },
    0.06,
    0.06
  );

  // 5. Charred/damaged building texture
  const damagedFacade = makeCanvasTexture(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#241e1c';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 300; i++) {
        const x = (i * 53) % w;
        const y = (i * 29) % h;
        ctx.fillStyle = i % 4 === 0 ? 'rgba(90,65,50,0.22)' : 'rgba(8,6,5,0.45)';
        ctx.fillRect(x, y, 6, 6);
      }
      // Soot streaks & blown-out windows
      ctx.fillStyle = '#0c0a09';
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) {
          ctx.fillRect(c * 32 + 7, r * 40 + 10, 16, 20);
        }
      }
    },
    0.08,
    0.08
  );

  return {
    residentialFacade,
    industrialFacade,
    bunkerFacade,
    darkRoof,
    damagedFacade,
  };
}
