import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import {
  Camera,
  CheckCircle2,
  Flame,
  Radio,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Thermometer,
  Video,
  ZoomIn,
} from 'lucide-react';
import { fetchOsmSceneContext, requestDebrief } from '../services/api';
import { soundEngine } from '../services/sound';
import { useGameStore } from '../store/gameStore';
import {
  FlightProfile,
  OsmBuilding,
  OsmPolygon,
  OsmSceneContext,
  OsmSpecialStructure,
} from '../types/game';
import {
  analyzeSatelliteTexture,
  isNearAnyRoad,
  pointInPolygon,
  TerrainGrid,
} from '../utils/terrainAnalysis';
import { createBuildingTextures } from '../utils/proceduralTextures';

export { analyzeSatelliteTexture };

type SensorMode = 'fpv' | 'eo' | 'flir_whot' | 'flir_bhot';
type ZoomLevel = 1 | 2 | 4;

const EMPTY_SCENE_CONTEXT: OsmSceneContext = {
  buildings: [],
  waterPolygons: [],
  forestPolygons: [],
  aerowayPolygons: [],
  roads: [],
  specialStructures: [],
  dominantBiome: 'rural',
  source: 'fallback',
};

const FLIR_GROUND_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLIR_GROUND_FRAGMENT = `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uIsBhot;
  varying vec2 vUv;
  void main() {
    vec3 col = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : vec3(0.18, 0.21, 0.19);
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    // Map cold terrain to dark thermal band [0.07 .. 0.34] in WHOT
    float coldTemp = clamp(luma * 0.30 + 0.06, 0.05, 0.36);
    float outVal = uIsBhot > 0.5 ? (1.0 - coldTemp) : coldTemp;
    gl_FragColor = vec4(vec3(outVal), 1.0);
  }
`;

const WATER_RIPPLE_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WATER_RIPPLE_FRAGMENT = `
  uniform float uTime;
  uniform float uIsFlir;
  uniform float uIsBhot;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 42.0;
    float w1 = sin(p.x * 1.4 + uTime * 1.8) * cos(p.y * 1.1 - uTime * 1.3);
    float w2 = sin((p.x + p.y) * 1.9 - uTime * 2.2);
    float glint = smoothstep(0.62, 0.96, (w1 + w2) * 0.5 + 0.5);
    if (uIsFlir > 0.5) {
      float v = uIsBhot > 0.5 ? 0.86 : 0.10;
      gl_FragColor = vec4(vec3(v), 0.18 + glint * 0.08);
    } else {
      vec3 base = vec3(0.08, 0.24, 0.34);
      vec3 spec = vec3(0.75, 0.88, 0.96);
      vec3 col = mix(base, spec, glint * 0.55);
      gl_FragColor = vec4(col, 0.24 + glint * 0.22);
    }
  }
`;

/**
 * Loads the server-proxied Esri satellite tile as a 3D ground texture, runs pixel
 * segmentation via analyzeSatelliteTexture, and switches seamlessly to an honest
 * thermal shader in FLIR WHOT/BHOT modes.
 */
const SatelliteGround: React.FC<{
  lat: number;
  lng: number;
  waterPolygons: OsmPolygon[];
  forestPolygons: OsmPolygon[];
  isWaterImpact: boolean;
  sensorMode: SensorMode;
  onTerrainAnalyzed: (grid: TerrainGrid) => void;
}> = ({
  lat,
  lng,
  waterPolygons,
  forestPolygons,
  isWaterImpact,
  sensorMode,
  onTerrainAnalyzed,
}) => {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);

  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      setTexture(tex);
      setLoadedImg(img);
    };
    img.onerror = () => {
      if (!cancelled) {
        setTexture(null);
        setLoadedImg(null);
      }
    };
    img.src = `/api/osm/satellite-tile?lat=${lat}&lng=${lng}&span=800`;

    return () => {
      cancelled = true;
    };
  }, [lat, lng]);

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  // Re-run pixel segmentation whenever the satellite image or OSM polygons update
  useEffect(() => {
    if (!loadedImg) return;
    const grid = analyzeSatelliteTexture(loadedImg, 64, waterPolygons, 800, forestPolygons);
    onTerrainAnalyzed(grid);
  }, [loadedImg, waterPolygons, forestPolygons, onTerrainAnalyzed]);

  const flirShaderMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0 },
          uIsBhot: { value: 0 },
        },
        vertexShader: FLIR_GROUND_VERTEX,
        fragmentShader: FLIR_GROUND_FRAGMENT,
      }),
    []
  );

  useEffect(() => {
    flirShaderMat.uniforms.uMap.value = texture;
    flirShaderMat.uniforms.uHasMap.value = texture ? 1 : 0;
    flirShaderMat.uniforms.uIsBhot.value = isBhot ? 1 : 0;
  }, [flirShaderMat, texture, isBhot]);

  const waterShaderMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uIsFlir: { value: 0 },
          uIsBhot: { value: 0 },
        },
        vertexShader: WATER_RIPPLE_VERTEX,
        fragmentShader: WATER_RIPPLE_FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
    []
  );

  useFrame((_, delta) => {
    waterShaderMat.uniforms.uTime.value += delta;
    waterShaderMat.uniforms.uIsFlir.value = isFlir ? 1 : 0;
    waterShaderMat.uniforms.uIsBhot.value = isBhot ? 1 : 0;
  });

  useEffect(() => {
    return () => {
      flirShaderMat.dispose();
      waterShaderMat.dispose();
    };
  }, [flirShaderMat, waterShaderMat]);

  const waterPolyMeshes = useMemo(() => {
    return waterPolygons
      .map((wp) => {
        if (wp.polygon.length < 3) return null;
        const shape = new THREE.Shape();
        wp.polygon.forEach(([x, z], idx) => {
          if (idx === 0) shape.moveTo(x, -z);
          else shape.lineTo(x, -z);
        });
        shape.closePath();
        return { id: wp.id, geom: new THREE.ShapeGeometry(shape) };
      })
      .filter(Boolean) as Array<{ id: number; geom: THREE.ShapeGeometry }>;
  }, [waterPolygons]);

  useEffect(() => {
    return () => {
      waterPolyMeshes.forEach((m) => m.geom.dispose());
    };
  }, [waterPolyMeshes]);

  return (
    <group>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        position={[0, 0, 0]}
        material={isFlir ? flirShaderMat : undefined}
      >
        <planeGeometry args={[800, 800]} />
        {!isFlir && (
          <meshStandardMaterial
            map={texture || undefined}
            color={texture ? '#ffffff' : '#263029'}
            roughness={0.92}
            metalness={0.05}
          />
        )}
      </mesh>

      {/* Subtle animated water surface on water impacts or OSM water polygons */}
      {isWaterImpact && waterPolyMeshes.length === 0 && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.12, 0]}
          material={waterShaderMat}
        >
          <planeGeometry args={[800, 800]} />
        </mesh>
      )}
      {waterPolyMeshes.map((wp) => (
        <mesh
          key={wp.id}
          geometry={wp.geom}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.14, 0]}
          material={waterShaderMat}
        />
      ))}
    </group>
  );
};

interface PreparedBuilding {
  id: number;
  geom: THREE.ExtrudeGeometry;
  cx: number;
  cz: number;
  dist: number;
  height: number;
  type: string;
  isHangar: boolean;
  archLength: number;
  archWidth: number;
  archAngle: number;
}

/**
 * Extrudes real OSM building footprints with procedural facade textures, dark roofs,
 * arched hangar roofs, blast damage/collapse, and honest FLIR thermal shading.
 */
const BuildingsLayer: React.FC<{
  buildings: OsmBuilding[];
  terrainGrid: TerrainGrid | null;
  impacted: boolean;
  blastRadius: number;
  sensorMode: SensorMode;
}> = ({ buildings, terrainGrid, impacted, blastRadius, sensorMode }) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';

  const textures = useMemo(() => createBuildingTextures(), []);
  useEffect(() => {
    return () => {
      textures.residentialFacade.dispose();
      textures.industrialFacade.dispose();
      textures.bunkerFacade.dispose();
      textures.darkRoof.dispose();
      textures.damagedFacade.dispose();
    };
  }, [textures]);

  const materials = useMemo(() => {
    const roofEo = new THREE.MeshStandardMaterial({
      map: textures.darkRoof,
      roughness: 0.92,
      metalness: 0.08,
    });
    const resEo = new THREE.MeshStandardMaterial({
      map: textures.residentialFacade,
      roughness: 0.85,
      metalness: 0.05,
    });
    const indEo = new THREE.MeshStandardMaterial({
      map: textures.industrialFacade,
      roughness: 0.72,
      metalness: 0.25,
    });
    const bunkerEo = new THREE.MeshStandardMaterial({
      map: textures.bunkerFacade,
      roughness: 0.95,
      metalness: 0.04,
    });
    const damagedEo = new THREE.MeshStandardMaterial({
      map: textures.damagedFacade,
      roughness: 0.96,
      metalness: 0.05,
    });
    const damagedRoofEo = new THREE.MeshStandardMaterial({
      color: '#1b1614',
      roughness: 0.98,
    });

    const flirIntact = new THREE.MeshBasicMaterial({
      color: isBhot ? '#9aa2aa' : '#656d75',
    });
    const flirRoof = new THREE.MeshBasicMaterial({
      color: isBhot ? '#adb5bd' : '#525960',
    });
    const flirDamaged = new THREE.MeshBasicMaterial({
      color: isBhot ? '#22262a' : '#d8dde2',
    });

    return {
      roofEo,
      resEo,
      indEo,
      bunkerEo,
      damagedEo,
      damagedRoofEo,
      flirIntact,
      flirRoof,
      flirDamaged,
    };
  }, [textures, isBhot]);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [materials]);

  const prepared = useMemo<PreparedBuilding[]>(() => {
    return buildings
      .map((b) => {
        if (b.polygon.length < 3) return null;
        const cx = b.polygon.reduce((s, p) => s + p[0], 0) / b.polygon.length;
        const cz = b.polygon.reduce((s, p) => s + p[1], 0) / b.polygon.length;
        const dist = Math.hypot(cx, cz);

        // Local coordinates relative to centroid so collapse/tilt pivots cleanly
        const shape = new THREE.Shape();
        b.polygon.forEach(([x, z], idx) => {
          const lx = x - cx;
          const lz = z - cz;
          if (idx === 0) shape.moveTo(lx, -lz);
          else shape.lineTo(lx, -lz);
        });
        shape.closePath();

        const isHangar = b.type === 'hangar' || b.roofShape === 'round';
        const wallH = isHangar ? b.height * 0.65 : b.height;
        const geom = new THREE.ExtrudeGeometry(shape, {
          depth: wallH,
          bevelEnabled: false,
        });

        // Estimate principal axis for arched hangar roof
        let longestEdgeLen = 10;
        let archAngle = 0;
        for (let i = 0; i < b.polygon.length; i++) {
          const p1 = b.polygon[i];
          const p2 = b.polygon[(i + 1) % b.polygon.length];
          const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
          if (len > longestEdgeLen) {
            longestEdgeLen = len;
            archAngle = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
          }
        }
        // Project polygon onto principal axis & perpendicular to get length/width
        const cosA = Math.cos(-archAngle);
        const sinA = Math.sin(-archAngle);
        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;
        for (const [x, z] of b.polygon) {
          const dx = x - cx;
          const dz = z - cz;
          const u = dx * cosA - dz * sinA;
          const v = dx * sinA + dz * cosA;
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const archLength = Math.max(8, maxU - minU);
        const archWidth = Math.max(6, maxV - minV);

        return {
          id: b.id,
          geom,
          cx,
          cz,
          dist,
          height: b.height,
          type: b.type,
          isHangar,
          archLength,
          archWidth,
          archAngle,
        };
      })
      .filter(Boolean) as PreparedBuilding[];
  }, [buildings]);

  useEffect(() => {
    return () => {
      prepared.forEach((p) => p.geom.dispose());
    };
  }, [prepared]);

  // Per-building EO roof materials tinted with the exact satellite roof color at (cx, cz)
  const buildingRoofMaterials = useMemo(() => {
    const map = new Map<number, THREE.MeshStandardMaterial>();
    if (!terrainGrid) return map;
    for (const b of prepared) {
      const [r, g, bl] = terrainGrid.getColorAt(b.cx, b.cz);
      const col = new THREE.Color().setRGB(
        Math.min(1, (r / 255) * 1.18),
        Math.min(1, (g / 255) * 1.18),
        Math.min(1, (bl / 255) * 1.18),
        THREE.SRGBColorSpace
      );
      map.set(
        b.id,
        new THREE.MeshStandardMaterial({
          map: textures.darkRoof,
          color: col,
          roughness: 0.9,
          metalness: 0.08,
        })
      );
    }
    return map;
  }, [prepared, terrainGrid, textures]);

  useEffect(() => {
    return () => {
      buildingRoofMaterials.forEach((m) => m.dispose());
    };
  }, [buildingRoofMaterials]);

  if (prepared.length === 0) return null;

  return (
    <group>
      {prepared.map((b) => {
        const damaged = impacted && b.dist < blastRadius * 0.85;
        const severity = damaged ? Math.max(0.32, b.dist / (blastRadius * 0.85)) : 1;

        let facadeMat = materials.resEo;
        if (b.type === 'hangar' || b.type === 'industrial' || b.type === 'warehouse') {
          facadeMat = materials.indEo;
        } else if (b.type === 'bunker' || b.type === 'military') {
          facadeMat = materials.bunkerEo;
        }

        const roofMatEo = buildingRoofMaterials.get(b.id) ?? materials.roofEo;

        const matPair = isFlir
          ? damaged
            ? [materials.flirDamaged, materials.flirDamaged]
            : [materials.flirRoof, materials.flirIntact]
          : damaged
            ? [materials.damagedRoofEo, materials.damagedEo]
            : [roofMatEo, facadeMat];

        const tiltX = damaged ? ((b.id % 5) - 2) * 0.045 : 0;
        const tiltZ = damaged ? (((b.id * 3) % 5) - 2) * 0.045 : 0;

        return (
          <group
            key={b.id}
            position={[b.cx, 0, b.cz]}
            rotation={[tiltX, 0, tiltZ]}
            scale={[1, damaged ? severity * 0.65 : 1, 1]}
          >
            <mesh
              geometry={b.geom}
              rotation={[-Math.PI / 2, 0, 0]}
              material={matPair}
              castShadow
              receiveShadow
            />

            {/* Arched roof for hangars */}
            {b.isHangar && (
              <mesh
                position={[0, b.height * 0.65, 0]}
                rotation={[0, -b.archAngle, Math.PI / 2]}
                scale={[b.height * 0.35 / Math.max(1, b.archWidth * 0.5), 1, 1]}
                material={
                  isFlir
                    ? damaged
                      ? materials.flirDamaged
                      : materials.flirRoof
                    : damaged
                      ? materials.damagedRoofEo
                      : roofMatEo
                }
                castShadow
              >
                <cylinderGeometry
                  args={[b.archWidth * 0.5, b.archWidth * 0.5, b.archLength, 14, 1, false, 0, Math.PI]}
                />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
};

/**
 * Renders OSM special structures: fuel storage tanks, masts/towers, radar domes, concrete piers.
 */
const SpecialStructuresLayer: React.FC<{
  structures: OsmSpecialStructure[];
  impacted: boolean;
  blastRadius: number;
  sensorMode: SensorMode;
}> = ({ structures, impacted, blastRadius, sensorMode }) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';

  const pierGeoms = useMemo(() => {
    const map = new Map<number, THREE.ExtrudeGeometry>();
    for (const s of structures) {
      if (s.kind === 'pier' && s.polygon && s.polygon.length >= 3) {
        const shape = new THREE.Shape();
        s.polygon.forEach(([x, z], idx) => {
          if (idx === 0) shape.moveTo(x, -z);
          else shape.lineTo(x, -z);
        });
        shape.closePath();
        map.set(s.id, new THREE.ExtrudeGeometry(shape, { depth: s.height, bevelEnabled: false }));
      }
    }
    return map;
  }, [structures]);

  useEffect(() => {
    return () => {
      pierGeoms.forEach((g) => g.dispose());
    };
  }, [pierGeoms]);

  if (structures.length === 0) return null;

  const flirMetal = isBhot ? '#8e969e' : '#747c84';
  const flirHot = isBhot ? '#0c0c0c' : '#f4f6f8';

  return (
    <group>
      {structures.map((s) => {
        const dist = Math.hypot(s.x, s.z);
        const damaged = impacted && dist < blastRadius * 0.85;

        if (s.kind === 'storage_tank') {
          return (
            <group
              key={s.id}
              position={[s.x, 0, s.z]}
              scale={damaged ? [1.05, 0.35, 1.05] : [1, 1, 1]}
            >
              <mesh position={[0, s.height * 0.5, 0]} castShadow receiveShadow>
                <cylinderGeometry args={[s.radius, s.radius, s.height, 20]} />
                {isFlir ? (
                  <meshBasicMaterial color={damaged ? flirHot : flirMetal} />
                ) : (
                  <meshStandardMaterial
                    color={damaged ? '#1f1a18' : '#cbd5e1'}
                    roughness={0.55}
                    metalness={0.35}
                  />
                )}
              </mesh>
              <mesh position={[0, s.height, 0]}>
                <sphereGeometry args={[s.radius, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.35]} />
                {isFlir ? (
                  <meshBasicMaterial color={damaged ? flirHot : flirMetal} />
                ) : (
                  <meshStandardMaterial
                    color={damaged ? '#171311' : '#94a3b8'}
                    roughness={0.6}
                    metalness={0.3}
                  />
                )}
              </mesh>
            </group>
          );
        }

        if (s.kind === 'radar') {
          return (
            <group
              key={s.id}
              position={[s.x, 0, s.z]}
              rotation={damaged ? [0.4, 0, 0.3] : [0, 0, 0]}
              scale={damaged ? [1, 0.45, 1] : [1, 1, 1]}
            >
              <mesh position={[0, s.height * 0.35, 0]} castShadow>
                <cylinderGeometry args={[s.radius * 0.55, s.radius * 0.78, s.height * 0.7, 10]} />
                {isFlir ? (
                  <meshBasicMaterial color={damaged ? flirHot : flirMetal} />
                ) : (
                  <meshStandardMaterial color={damaged ? '#26211f' : '#64748b'} roughness={0.85} />
                )}
              </mesh>
              <mesh position={[0, s.height * 0.78, 0]} castShadow>
                <icosahedronGeometry args={[s.radius * 0.95, 2]} />
                {isFlir ? (
                  <meshBasicMaterial color={damaged ? flirHot : isBhot ? '#6e767e' : '#9aa4ae'} />
                ) : (
                  <meshStandardMaterial color={damaged ? '#2c2624' : '#e2e8f0'} roughness={0.4} />
                )}
              </mesh>
            </group>
          );
        }

        if (s.kind === 'tower') {
          return (
            <group
              key={s.id}
              position={[s.x, 0, s.z]}
              rotation={damaged ? [0.85, 0, 0.25] : [0, 0, 0]}
            >
              <mesh position={[0, s.height * 0.5, 0]} castShadow>
                <cylinderGeometry args={[0.45, s.radius * 0.6, s.height, 6]} />
                {isFlir ? (
                  <meshBasicMaterial color={damaged ? flirHot : flirMetal} />
                ) : (
                  <meshStandardMaterial color={damaged ? '#241f1d' : '#94a3b8'} metalness={0.45} roughness={0.6} />
                )}
              </mesh>
              {!damaged && (
                <mesh position={[0, s.height + 0.6, 0]}>
                  <sphereGeometry args={[0.7, 8, 8]} />
                  <meshBasicMaterial color={isFlir ? flirHot : '#ef4444'} />
                </mesh>
              )}
            </group>
          );
        }

        if (s.kind === 'pier') {
          const geom = pierGeoms.get(s.id);
          if (!geom) return null;
          return (
            <mesh key={s.id} geometry={geom} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              {isFlir ? (
                <meshBasicMaterial color={isBhot ? '#a4acb4' : '#586068'} />
              ) : (
                <meshStandardMaterial color={damaged ? '#2e2926' : '#7b8188'} roughness={0.9} />
              )}
            </mesh>
          );
        }

        return null;
      })}
    </group>
  );
};

interface TreeInstanceData {
  x: number;
  z: number;
  height: number;
  radius: number;
  shade: number;
  asymX: number;
  asymZ: number;
  rotY: number;
  dist: number;
}

/**
 * InstancedMesh dense color-adaptive forest layer.
 * IRONCLAD RULES:
 * - Spawns up to 1800 trees using a fast spatial hash grid (3.5-4.5m min spacing).
 * - Spawns ONLY inside OSM forestPolygons or satellite 'forest' cells (never on 'grass').
 * - Strictly excludes water, paved, aeroways, roads, buildings, and special structures.
 * - Colors canopies directly from the satellite pixel at (x, z) and adapts crown shape by latitude.
 */
const TreesInstancedLayer: React.FC<{
  sceneContext: OsmSceneContext;
  terrainGrid: TerrainGrid | null;
  impactLat: number;
  isWaterImpact: boolean;
  impacted: boolean;
  blastRadius: number;
  sensorMode: SensorMode;
  seed: number;
}> = ({
  sceneContext,
  terrainGrid,
  impactLat,
  isWaterImpact,
  impacted,
  blastRadius,
  sensorMode,
  seed,
}) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';
  const isConifer = Math.abs(impactLat) > 54;

  const trees = useMemo<TreeInstanceData[]>(() => {
    const result: TreeInstanceData[] = [];
    const maxTrees = 1800;
    const {
      forestPolygons,
      waterPolygons,
      aerowayPolygons,
      buildings,
      roads,
      specialStructures,
    } = sceneContext;

    // If neither forestPolygons nor terrainGrid has forest, spawn 0 trees
    const hasForestPolys = forestPolygons.length > 0;
    const hasForestCells = Boolean(terrainGrid && terrainGrid.forestRatio > 0.004);
    if (!hasForestPolys && !hasForestCells) return [];

    // Deterministic PRNG
    let rng = Math.floor(Math.abs(seed * 10000)) % 2147483647 || 1337;
    const nextRand = () => {
      rng = (rng * 16807) % 2147483647;
      return (rng - 1) / 2147483646;
    };

    const isForbidden = (x: number, z: number): boolean => {
      const dist = Math.hypot(x, z);
      if (isWaterImpact && dist < 24) return true;
      if (waterPolygons.some((w) => pointInPolygon(x, z, w.polygon))) return true;
      if (aerowayPolygons.some((a) => pointInPolygon(x, z, a.polygon))) return true;
      if (buildings.some((b) => pointInPolygon(x, z, b.polygon))) return true;
      if (isNearAnyRoad(x, z, roads, 4.5)) return true;
      if (
        specialStructures.some(
          (s) => Math.hypot(x - s.x, z - s.z) < s.radius + 8
        )
      ) {
        return true;
      }
      return false;
    };

    // Fast O(1) spatial hash grid for 3.5-4.5m minimum tree spacing
    const cellSize = 4.5;
    const grid = new Map<number, Array<[number, number]>>();
    const hashKey = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);

    const isTooClose = (x: number, z: number, minDistSq: number): boolean => {
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = grid.get(hashKey(cx + dx, cz + dz));
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            const ddx = bucket[k][0] - x;
            const ddz = bucket[k][1] - z;
            if (ddx * ddx + ddz * ddz < minDistSq) return true;
          }
        }
      }
      return false;
    };

    const insertHash = (x: number, z: number) => {
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      const key = hashKey(cx, cz);
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push([x, z]);
    };

    const attempts = 16000;
    for (let i = 0; i < attempts && result.length < maxTrees; i++) {
      const x = (nextRand() - 0.5) * 760;
      const z = (nextRand() - 0.5) * 760;

      const cell = terrainGrid ? terrainGrid.getCellAt(x, z) : 'barren';
      if (cell === 'water' || cell === 'paved') continue;

      const inForestPoly =
        hasForestPolys && forestPolygons.some((f) => pointInPolygon(x, z, f.polygon));
      // Strictly ONLY 'forest' cells or OSM forestPolygons — NEVER 'grass' or 'barren'
      if (!inForestPoly && cell !== 'forest') continue;

      const minStep = 3.5 + nextRand() * 1.0; // 3.5..4.5m
      if (isTooClose(x, z, minStep * minStep)) continue;
      if (isForbidden(x, z)) continue;

      insertHash(x, z);
      result.push({
        x,
        z,
        height: 6.5 + nextRand() * 7.5,
        radius: 2.3 + nextRand() * 2.3,
        shade: nextRand(),
        asymX: 0.82 + nextRand() * 0.36,
        asymZ: 0.82 + nextRand() * 0.36,
        rotY: nextRand() * Math.PI * 2,
        dist: Math.hypot(x, z),
      });
    }

    return result;
  }, [sceneContext, terrainGrid, isWaterImpact, seed]);

  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const lowerCrownRef = useRef<THREE.InstancedMesh>(null);
  const upperCrownRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    if (trees.length === 0) return;
    const dummy = new THREE.Object3D();
    const lowerColor = new THREE.Color();
    const upperColor = new THREE.Color();

    trees.forEach((t, i) => {
      const damaged = impacted && t.dist < blastRadius * 0.78;
      const trunkH = t.height * 0.34;

      // Trunk
      dummy.position.set(t.x, damaged ? 0.6 : trunkH * 0.5, t.z);
      dummy.rotation.set(damaged ? 1.1 : 0, t.rotY, damaged ? 0.4 : 0);
      dummy.scale.set(
        t.radius * 0.15,
        damaged ? trunkH * 0.45 : trunkH,
        t.radius * 0.15
      );
      dummy.updateMatrix();
      trunkRef.current?.setMatrixAt(i, dummy.matrix);

      if (isConifer) {
        // Coniferous stacked cones (northern latitudes |lat| > 54)
        const lowerH = t.height * 0.52;
        dummy.position.set(t.x, damaged ? 0.9 : trunkH + lowerH * 0.42, t.z);
        dummy.rotation.set(damaged ? 0.9 : 0, t.rotY, 0);
        dummy.scale.set(
          damaged ? t.radius * 0.55 : t.radius,
          damaged ? lowerH * 0.32 : lowerH,
          damaged ? t.radius * 0.55 : t.radius
        );
        dummy.updateMatrix();
        lowerCrownRef.current?.setMatrixAt(i, dummy.matrix);

        const upperH = t.height * 0.42;
        dummy.position.set(t.x, damaged ? 1.2 : trunkH + lowerH * 0.72 + upperH * 0.3, t.z);
        dummy.rotation.set(damaged ? 0.9 : 0, t.rotY + 0.5, 0);
        dummy.scale.set(
          damaged ? t.radius * 0.35 : t.radius * 0.72,
          damaged ? upperH * 0.25 : upperH,
          damaged ? t.radius * 0.35 : t.radius * 0.72
        );
        dummy.updateMatrix();
        upperCrownRef.current?.setMatrixAt(i, dummy.matrix);
      } else {
        // Deciduous flattened asymmetric crowns (temperate/southern latitudes |lat| <= 54)
        const lowerR = t.radius * 1.12;
        const lowerY = t.radius * 0.68;
        dummy.position.set(t.x, damaged ? 0.85 : trunkH + lowerY * 0.65, t.z);
        dummy.rotation.set(damaged ? 0.85 : (t.shade - 0.5) * 0.18, t.rotY, (t.asymX - 1) * 0.2);
        dummy.scale.set(
          damaged ? lowerR * 0.5 : lowerR * t.asymX,
          damaged ? lowerY * 0.3 : lowerY,
          damaged ? lowerR * 0.5 : lowerR * t.asymZ
        );
        dummy.updateMatrix();
        lowerCrownRef.current?.setMatrixAt(i, dummy.matrix);

        const upperR = t.radius * 0.82;
        const upperY = t.radius * 0.56;
        dummy.position.set(
          t.x + (t.asymX - 1) * 0.9,
          damaged ? 1.1 : trunkH + lowerY * 1.25 + upperY * 0.25,
          t.z + (t.asymZ - 1) * 0.9
        );
        dummy.rotation.set(damaged ? 0.9 : (0.5 - t.shade) * 0.2, t.rotY + 1.1, 0);
        dummy.scale.set(
          damaged ? upperR * 0.35 : upperR * t.asymZ,
          damaged ? upperY * 0.25 : upperY,
          damaged ? upperR * 0.35 : upperR * t.asymX
        );
        dummy.updateMatrix();
        upperCrownRef.current?.setMatrixAt(i, dummy.matrix);
      }

      // Canopy color: exact satellite pixel color in EO, thermal grey in FLIR, charred if damaged
      if (isFlir) {
        const v = damaged ? (isBhot ? 0.28 : 0.72) : isBhot ? 0.74 : 0.24 + t.shade * 0.06;
        lowerColor.setRGB(v, v, v);
        upperColor.setRGB(v, v, v);
      } else if (damaged) {
        lowerColor.set('#26211e');
        upperColor.set('#221d1a');
      } else if (terrainGrid) {
        const [r, g, b] = terrainGrid.getColorAt(t.x, t.z);
        const jitter = 0.93 + t.shade * 0.14; // ±7% individual brightness variation
        lowerColor.setRGB(
          Math.min(1, (r / 255) * 0.85 * jitter),
          Math.min(1, (g / 255) * 0.85 * jitter),
          Math.min(1, (b / 255) * 0.85 * jitter),
          THREE.SRGBColorSpace
        );
        upperColor.setRGB(
          Math.min(1, (r / 255) * 1.12 * jitter),
          Math.min(1, (g / 255) * 1.12 * jitter),
          Math.min(1, (b / 255) * 1.12 * jitter),
          THREE.SRGBColorSpace
        );
      } else {
        lowerColor.setHSL(0.31 + t.shade * 0.08, 0.34 + t.shade * 0.12, 0.16 + t.shade * 0.07);
        upperColor.copy(lowerColor).offsetHSL(0.01, 0.04, 0.04);
      }
      lowerCrownRef.current?.setColorAt(i, lowerColor);
      upperCrownRef.current?.setColorAt(i, upperColor);
    });

    if (trunkRef.current) trunkRef.current.instanceMatrix.needsUpdate = true;
    if (lowerCrownRef.current) {
      lowerCrownRef.current.instanceMatrix.needsUpdate = true;
      if (lowerCrownRef.current.instanceColor) {
        lowerCrownRef.current.instanceColor.needsUpdate = true;
      }
    }
    if (upperCrownRef.current) {
      upperCrownRef.current.instanceMatrix.needsUpdate = true;
      if (upperCrownRef.current.instanceColor) {
        upperCrownRef.current.instanceColor.needsUpdate = true;
      }
    }
  }, [trees, terrainGrid, isConifer, impacted, blastRadius, isFlir, isBhot]);

  if (trees.length === 0) return null;

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, trees.length]}>
        <cylinderGeometry args={[0.7, 1, 1, 5]} />
        {isFlir ? (
          <meshBasicMaterial color={isBhot ? '#b6bcc2' : '#2a2e33'} />
        ) : (
          <meshStandardMaterial color="#4a3728" roughness={0.95} />
        )}
      </instancedMesh>
      <instancedMesh
        key={isConifer ? 'conifer-lo' : 'decid-lo'}
        ref={lowerCrownRef}
        args={[undefined, undefined, trees.length]}
        castShadow
      >
        {isConifer ? (
          <coneGeometry args={[1, 1, 6]} />
        ) : (
          <icosahedronGeometry args={[1, 1]} />
        )}
        {isFlir ? (
          <meshBasicMaterial />
        ) : (
          <meshStandardMaterial roughness={0.92} />
        )}
      </instancedMesh>
      <instancedMesh
        key={isConifer ? 'conifer-hi' : 'decid-hi'}
        ref={upperCrownRef}
        args={[undefined, undefined, trees.length]}
        castShadow
      >
        {isConifer ? (
          <coneGeometry args={[1, 1, 6]} />
        ) : (
          <icosahedronGeometry args={[1, 1]} />
        )}
        {isFlir ? (
          <meshBasicMaterial />
        ) : (
          <meshStandardMaterial roughness={0.9} />
        )}
      </instancedMesh>
    </group>
  );
};

/**
 * InstancedMesh gravity-driven flying debris chunks on land explosions.
 */
const DebrisInstancedLayer: React.FC<{
  impactElapsed: number;
  blastRadius: number;
  sensorMode: SensorMode;
}> = ({ impactElapsed, blastRadius, sensorMode }) => {
  const count = 110;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';

  const debris = useMemo(() => {
    const scale = Math.max(0.75, Math.min(2.0, blastRadius / 90));
    const arr = [];
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + ((i * 19) % 10) * 0.1;
      const spd = (14 + ((i * 37) % 36)) * scale;
      const vy = (18 + ((i * 23) % 38)) * scale;
      arr.push({
        vx: Math.cos(ang) * spd,
        vy,
        vz: Math.sin(ang) * spd,
        size: (0.45 + ((i * 13) % 10) * 0.14) * Math.min(1.5, scale),
        rx: (i % 7) * 0.8 + 1.2,
        rz: (i % 5) * 0.9 + 0.8,
      });
    }
    return arr;
  }, [blastRadius]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(() => {
    if (!meshRef.current || impactElapsed < 0) return;
    const t = impactElapsed;
    const g = 26;
    for (let i = 0; i < count; i++) {
      const d = debris[i];
      const flightTime = (2 * d.vy) / g;
      const tc = Math.min(t, flightTime);
      const x = d.vx * tc;
      const y = Math.max(d.size * 0.5, 2 + d.vy * tc - 0.5 * g * tc * tc);
      const z = d.vz * tc;
      dummy.position.set(x, y, z);
      dummy.rotation.set(d.rx * tc, d.rz * tc * 0.7, d.rx * tc * 0.5);
      dummy.scale.setScalar(d.size);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  if (impactElapsed < 0) return null;

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]} castShadow>
      <dodecahedronGeometry args={[1, 0]} />
      {isFlir ? (
        <meshBasicMaterial color={isBhot ? '#101010' : '#f0f2f5'} />
      ) : (
        <meshStandardMaterial color="#3b3532" roughness={0.95} />
      )}
    </instancedMesh>
  );
};

/**
 * Water impact physics: 60-110m white water & foam plume, concentric waves, and steam mist.
 */
const WaterImpactEffects: React.FC<{
  impactElapsed: number;
  blastRadius: number;
  sensorMode: SensorMode;
}> = ({ impactElapsed, blastRadius, sensorMode }) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';
  const scaleFactor = Math.max(0.85, Math.min(1.65, blastRadius / 85));
  const maxPlumeHeight = Math.min(110, Math.max(64, 72 * scaleFactor));

  const sprayParticles = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 44; i++) {
      const ang = (i / 44) * Math.PI * 2 + (i % 5) * 0.35;
      const isCore = i < 20;
      arr.push({
        ang,
        radial: isCore ? 2 + (i % 6) * 2.1 : 10 + (i % 9) * 3.8,
        heightFrac: isCore ? 0.35 + (i / 20) * 0.65 : 0.12 + ((i - 20) / 24) * 0.42,
        size: (isCore ? 5.2 : 7.5) + (i % 4) * 2.2,
        isCore,
      });
    }
    return arr;
  }, []);

  if (impactElapsed < 0) return null;

  const flashOpacity = Math.max(0, 1 - impactElapsed * 3.0);
  // Plume shoots up fast in 1.2s, holds majesty, then gradually subsides into mist
  const riseFactor = Math.min(1, impactElapsed / 1.15);
  const settleFactor = impactElapsed > 3.2 ? Math.max(0.32, 1 - (impactElapsed - 3.2) * 0.08) : 1;
  const currentPlumeH = maxPlumeHeight * Math.sin(riseFactor * Math.PI * 0.5) * settleFactor;
  const plumeOpacity = Math.max(0.24, 0.92 - impactElapsed * 0.045);

  const flirHot = isBhot ? '#050505' : '#ffffff';
  const waterCol = isFlir ? (isBhot ? '#dce2e8' : '#1e252c') : '#eef7ff';
  const foamCol = isFlir ? (isBhot ? '#cfd6dc' : '#2c343c') : '#ffffff';
  const waveRings = [0, 0.55, 1.15, 1.85, 2.6];

  return (
    <group position={[0, 0.25, 0]}>
      {/* Brief initial detonation flash */}
      {flashOpacity > 0.01 && (
        <>
          <pointLight
            position={[0, 14, 0]}
            intensity={flashOpacity * 450}
            distance={280}
            color="#fff7ed"
          />
          <mesh position={[0, 7, 0]}>
            <sphereGeometry args={[(7 + impactElapsed * 22) * scaleFactor, 16, 16]} />
            <meshBasicMaterial
              color={isFlir ? flirHot : '#fffbeb'}
              transparent
              opacity={flashOpacity}
            />
          </mesh>
        </>
      )}

      {/* Concentric expanding water waves */}
      {waveRings.map((delay, idx) => {
        const wt = impactElapsed - delay;
        if (wt <= 0) return null;
        const r = 6 + wt * 28 * scaleFactor;
        const opacity = Math.max(0, 0.78 - wt * 0.13);
        if (opacity <= 0.02) return null;
        return (
          <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25 + idx * 0.03, 0]}>
            <ringGeometry args={[Math.max(1, r - 3.2 - wt * 0.8), r, 48]} />
            <meshBasicMaterial
              color={foamCol}
              transparent
              opacity={opacity}
              side={THREE.DoubleSide}
            />
          </mesh>
        );
      })}

      {/* Churning white foam patch at impact center */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.2, 0]}>
        <circleGeometry args={[(14 + Math.min(impactElapsed, 6) * 3.5) * scaleFactor, 32]} />
        <meshBasicMaterial
          color={foamCol}
          transparent
          opacity={Math.max(0.22, 0.82 - impactElapsed * 0.05)}
        />
      </mesh>

      {/* Main tall water column (60-110m) */}
      <mesh position={[0, currentPlumeH * 0.48, 0]}>
        <cylinderGeometry
          args={[
            6.5 * scaleFactor * (0.6 + riseFactor * 0.7),
            16 * scaleFactor,
            Math.max(4, currentPlumeH),
            18,
          ]}
        />
        <meshStandardMaterial
          color={waterCol}
          emissive={isFlir ? '#000000' : '#b8d8f0'}
          emissiveIntensity={isFlir ? 0 : 0.18}
          transparent
          opacity={plumeOpacity}
          roughness={0.85}
        />
      </mesh>

      {/* Billowing foam droplets & steam mist */}
      {sprayParticles.map((p, idx) => {
        const spread = p.radial * scaleFactor * (0.55 + Math.min(impactElapsed, 5) * 0.24);
        const px = Math.cos(p.ang) * spread;
        const pz = Math.sin(p.ang) * spread;
        const py = Math.max(
          2.5,
          p.heightFrac * currentPlumeH + (p.isCore ? 0 : Math.min(impactElapsed, 6) * 2.2)
        );
        const s = p.size * scaleFactor * (0.7 + Math.min(impactElapsed, 4.5) * 0.22);
        return (
          <mesh key={idx} position={[px, py, pz]}>
            <dodecahedronGeometry args={[s, 1]} />
            <meshStandardMaterial
              color={p.isCore ? foamCol : waterCol}
              transparent
              opacity={Math.max(0.16, (p.isCore ? 0.8 : 0.56) - impactElapsed * 0.035)}
              roughness={0.95}
            />
          </mesh>
        );
      })}
    </group>
  );
};

/**
 * Land explosion effects: crater, scorch, flash, shockwave, fire core, smoke plumes,
 * and flying debris with honest FLIR WHOT/BHOT contrast.
 */
const LandExplosionEffects: React.FC<{
  impactElapsed: number;
  blastRadius: number;
  sensorMode: SensorMode;
}> = ({ impactElapsed, blastRadius, sensorMode }) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';
  const scaleFactor = Math.max(0.7, Math.min(2.2, blastRadius / 100));

  const smokeParticles = useMemo(() => {
    const arr: Array<{
      vx: number;
      vy: number;
      vz: number;
      size: number;
      isFire: boolean;
      delay: number;
    }> = [];
    for (let i = 0; i < 46; i++) {
      const ang = (i / 46) * Math.PI * 2 + (i % 3) * 0.4;
      const spd = 2 + (i % 7) * 1.45;
      arr.push({
        vx: Math.cos(ang) * spd * scaleFactor,
        vy: (6.5 + (i % 5) * 3.4) * scaleFactor,
        vz: Math.sin(ang) * spd * scaleFactor,
        size: (4.5 + (i % 4) * 2.8) * scaleFactor,
        isFire: i < 16,
        delay: (i % 6) * 0.08,
      });
    }
    return arr;
  }, [scaleFactor]);

  if (impactElapsed < 0) return null;

  const flashOpacity = Math.max(0, 1 - impactElapsed * 2.2);
  const shockRadius = Math.min(blastRadius * 1.15, 6 + impactElapsed * 95 * scaleFactor);
  const shockOpacity = Math.max(0, 0.85 - impactElapsed * 0.65);

  const flirPeakHot = isBhot ? '#050505' : '#ffffff';
  const flirWarmSmoke = isBhot ? '#222222' : '#dfe4ea';

  return (
    <group position={[0, 0.35, 0]}>
      {/* Ground Crater & Scorch Mark */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.15, 0]}>
        <circleGeometry args={[12 * scaleFactor, 32]} />
        <meshBasicMaterial
          color={isFlir ? flirPeakHot : '#12100f'}
          transparent
          opacity={0.94}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.2, 0]}>
        <ringGeometry args={[11 * scaleFactor, 22 * scaleFactor, 32]} />
        <meshBasicMaterial
          color={isFlir ? flirWarmSmoke : '#2b211b'}
          transparent
          opacity={0.68}
        />
      </mesh>

      {/* Detonation Flash */}
      {flashOpacity > 0.01 && (
        <>
          <pointLight
            position={[0, 18, 0]}
            intensity={flashOpacity * 600}
            distance={350}
            color="#ff9933"
          />
          <mesh position={[0, 8 * scaleFactor, 0]}>
            <sphereGeometry args={[(8 + impactElapsed * 28) * scaleFactor, 18, 18]} />
            <meshBasicMaterial
              color={isFlir ? flirPeakHot : '#fff3c4'}
              transparent
              opacity={flashOpacity}
            />
          </mesh>
        </>
      )}

      {/* Expanding Shockwave Ring */}
      {shockOpacity > 0.01 && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.2, 0]}>
          <ringGeometry args={[Math.max(1, shockRadius - 4), shockRadius, 48]} />
          <meshBasicMaterial
            color={isFlir ? flirPeakHot : '#fef3c7'}
            transparent
            opacity={shockOpacity}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Persistent Fire Core */}
      <pointLight
        position={[0, 10, 0]}
        intensity={45 + Math.sin(impactElapsed * 14) * 12}
        distance={140}
        color="#f97316"
      />

      {/* Dynamic Smoke & Fire Plumes */}
      {smokeParticles.map((p, idx) => {
        const t = Math.max(0, impactElapsed - p.delay);
        const loopT = p.isFire ? t % 2.4 : Math.min(t, 12);
        const px = p.vx * Math.min(loopT, 4.5) * 0.55;
        const py = 2 + p.vy * loopT * 0.65;
        const pz = p.vz * Math.min(loopT, 4.5) * 0.55;
        const grow = 1 + loopT * (p.isFire ? 0.35 : 0.48);
        const opacity = p.isFire
          ? Math.max(0, 0.9 - loopT * 0.38)
          : Math.max(0.2, 0.8 - loopT * 0.042);

        return (
          <mesh key={idx} position={[px, py, pz]}>
            <dodecahedronGeometry args={[p.size * grow, 1]} />
            {isFlir ? (
              <meshBasicMaterial
                color={p.isFire ? flirPeakHot : flirWarmSmoke}
                transparent
                opacity={opacity}
              />
            ) : (
              <meshStandardMaterial
                color={p.isFire ? '#f97316' : '#1e2024'}
                emissive={p.isFire ? '#ea580c' : '#000000'}
                emissiveIntensity={p.isFire ? 1.5 : 0}
                transparent
                opacity={opacity}
                roughness={1}
              />
            )}
          </mesh>
        );
      })}

      {/* Flying Debris with Gravity */}
      <DebrisInstancedLayer
        impactElapsed={impactElapsed}
        blastRadius={blastRadius}
        sensorMode={sensorMode}
      />
    </group>
  );
};

/**
 * Deterministic projectile position along approach azimuth and flight profile.
 * Shared by projectile rendering, contrail smoke chain, and air defense intercept guidance.
 */
function computeProjectilePosition(
  progress: number,
  weaponType: 'fpv' | 'missile',
  approachAzimuthDeg: number,
  flightProfile: FlightProfile,
  airburstIntercept: boolean,
  out = new THREE.Vector3()
): THREE.Vector3 {
  const p = Math.max(0, Math.min(1, progress));
  const azRad = (approachAzimuthDeg * Math.PI) / 180;
  const isLow = flightProfile === 'low_altitude';
  const startRadius =
    weaponType === 'fpv' ? (isLow ? 320 : 260) : isLow ? 380 : 310;
  const startHeight =
    weaponType === 'fpv' ? (isLow ? 58 : 195) : isLow ? 95 : 420;
  const arcBoost =
    weaponType === 'fpv' ? (isLow ? 10 : 32) : isLow ? 14 : 45;
  const endHeight = airburstIntercept ? 62 : 2;

  const startX = Math.sin(azRad) * startRadius;
  const startZ = -Math.cos(azRad) * startRadius;
  const ease = weaponType === 'fpv' ? Math.pow(p, 1.35) : Math.pow(p, 1.7);

  const x = THREE.MathUtils.lerp(startX, 0, ease);
  const y =
    THREE.MathUtils.lerp(startHeight, endHeight, ease) +
    Math.sin(p * Math.PI) * arcBoost;
  const z = THREE.MathUtils.lerp(startZ, 0, ease);
  return out.set(x, y, z);
}

/**
 * Detailed 3D projectile models (cruise/ballistic missile with jet exhaust & 32-puff contrail,
 * or X-wing loitering munition / FPV UAV with spinning pusher prop) oriented along velocity.
 */
const ProjectileWithTrail: React.FC<{
  elapsedRef: React.MutableRefObject<number>;
  flightDuration: number;
  weaponType: 'fpv' | 'missile';
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  airburstIntercept: boolean;
  sensorMode: SensorMode;
}> = ({
  elapsedRef,
  flightDuration,
  weaponType,
  approachAzimuthDeg,
  flightProfile,
  airburstIntercept,
  sensorMode,
}) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';
  const flirHot = isBhot ? '#050505' : '#ffffff';
  const flirWarm = isBhot ? '#2d3238' : '#d8dee6';

  const groupRef = useRef<THREE.Group>(null);
  const flameOuterRef = useRef<THREE.Mesh>(null);
  const flameInnerRef = useRef<THREE.Mesh>(null);
  const propRef = useRef<THREE.Group>(null);
  const trailRef = useRef<THREE.InstancedMesh>(null);

  const trailCount = 32;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const posCur = useMemo(() => new THREE.Vector3(), []);
  const posNext = useMemo(() => new THREE.Vector3(), []);
  const posTrail = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const t = elapsedRef.current;
    const progress = t / flightDuration;
    const active = progress < 1;

    if (groupRef.current) {
      groupRef.current.visible = active && sensorMode !== 'fpv';
      if (active) {
        computeProjectilePosition(
          progress,
          weaponType,
          approachAzimuthDeg,
          flightProfile,
          airburstIntercept,
          posCur
        );
        computeProjectilePosition(
          Math.min(1, progress + 0.008),
          weaponType,
          approachAzimuthDeg,
          flightProfile,
          airburstIntercept,
          posNext
        );
        groupRef.current.position.copy(posCur);
        if (posCur.distanceToSquared(posNext) > 1e-6) {
          groupRef.current.lookAt(posNext);
        }
      }
    }

    // Pulsing jet exhaust for missile
    if (weaponType === 'missile' && active) {
      const pulse = 0.86 + Math.sin(t * 58) * 0.14 + Math.cos(t * 91) * 0.08;
      if (flameOuterRef.current) {
        flameOuterRef.current.scale.set(1, pulse * 1.15, 1);
      }
      if (flameInnerRef.current) {
        flameInnerRef.current.scale.set(1, pulse, 1);
      }
    }

    // Spinning pusher propeller for loitering UAV
    if (weaponType === 'fpv' && active && propRef.current) {
      propRef.current.rotation.z = t * 55;
    }

    // Dynamic 32-puff contrail / smoke chain behind missile along actual trajectory
    if (weaponType === 'missile' && trailRef.current) {
      const postImpact = Math.max(0, t - flightDuration);
      const fadeAll = Math.max(0, 1 - postImpact / 4.2);

      for (let i = 0; i < trailCount; i++) {
        const age = (i + 1) * 0.055;
        const sampleT = Math.min(t, flightDuration) - age;
        if (sampleT <= 0.02 || fadeAll <= 0.02) {
          dummy.position.set(0, -500, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          trailRef.current.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const sampleProg = sampleT / flightDuration;
        computeProjectilePosition(
          sampleProg,
          weaponType,
          approachAzimuthDeg,
          flightProfile,
          airburstIntercept,
          posTrail
        );
        const totalAge = t - sampleT;
        const driftX = Math.sin(i * 1.7 + t * 0.6) * totalAge * 0.45;
        const driftZ = Math.cos(i * 2.1 + t * 0.5) * totalAge * 0.45;
        const radius = (0.75 + totalAge * 1.35) * (0.45 + 0.55 * fadeAll);
        dummy.position.set(posTrail.x + driftX, posTrail.y + totalAge * 0.3, posTrail.z + driftZ);
        dummy.rotation.set(i * 0.7, i * 1.1, 0);
        dummy.scale.setScalar(radius);
        dummy.updateMatrix();
        trailRef.current.setMatrixAt(i, dummy.matrix);
      }
      trailRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const bodyMat = isFlir ? (
    <meshBasicMaterial color={flirWarm} />
  ) : (
    <meshStandardMaterial color="#4b5563" roughness={0.78} metalness={0.25} />
  );
  const darkMat = isFlir ? (
    <meshBasicMaterial color={flirWarm} />
  ) : (
    <meshStandardMaterial color="#272e38" roughness={0.82} metalness={0.3} />
  );

  return (
    <>
      <group ref={groupRef}>
        {weaponType === 'missile' ? (
          <group scale={[1.25, 1.25, 1.25]}>
            {/* Elongated cylindrical fuselage along +Z */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.48, 0.52, 7.6, 12]} />
              {bodyMat}
            </mesh>
            {/* Ogive nosecone (2-stage tapered cone) */}
            <mesh position={[0, 0, 4.4]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.24, 0.48, 1.25, 12]} />
              {darkMat}
            </mesh>
            <mesh position={[0, 0, 5.45]} rotation={[Math.PI / 2, 0, 0]}>
              <coneGeometry args={[0.24, 0.95, 12]} />
              {darkMat}
            </mesh>
            {/* Swept mid-body cruise wings */}
            <mesh position={[1.75, -0.05, 0.1]} rotation={[0, -0.42, 0]}>
              <boxGeometry args={[3.2, 0.1, 0.95]} />
              {bodyMat}
            </mesh>
            <mesh position={[-1.75, -0.05, 0.1]} rotation={[0, 0.42, 0]}>
              <boxGeometry args={[3.2, 0.1, 0.95]} />
              {bodyMat}
            </mesh>
            {/* Ventral turbojet intake */}
            <mesh position={[0, -0.52, -1.1]}>
              <boxGeometry args={[0.45, 0.34, 1.5]} />
              {darkMat}
            </mesh>
            {/* Cruciform tail stabilizers (4 fins) */}
            <mesh position={[0, 0, -3.25]}>
              <boxGeometry args={[2.35, 0.08, 0.95]} />
              {darkMat}
            </mesh>
            <mesh position={[0, 0, -3.25]}>
              <boxGeometry args={[0.08, 2.35, 0.95]} />
              {darkMat}
            </mesh>
            {/* Exhaust nozzle */}
            <mesh position={[0, 0, -4.05]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.38, 0.32, 0.55, 10]} />
              <meshBasicMaterial color={isFlir ? flirHot : '#334155'} />
            </mesh>
            {/* Pulsing jet flame (outer orange + inner white-yellow core; brightest point in FLIR) */}
            <mesh
              ref={flameOuterRef}
              position={[0, 0, -5.55]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <coneGeometry args={[0.46, 2.9, 10]} />
              <meshBasicMaterial
                color={isFlir ? flirHot : '#f97316'}
                transparent
                opacity={isFlir ? 0.98 : 0.85}
              />
            </mesh>
            <mesh
              ref={flameInnerRef}
              position={[0, 0, -4.95]}
              rotation={[-Math.PI / 2, 0, 0]}
            >
              <coneGeometry args={[0.26, 1.65, 8]} />
              <meshBasicMaterial color={isFlir ? flirHot : '#fef9c3'} />
            </mesh>
            <pointLight color="#fb923c" intensity={45} distance={48} position={[0, 0, -4.8]} />
          </group>
        ) : (
          /* X-wing Loitering Munition / FPV UAV (Lancet / Switchblade silhouette) */
          <group scale={[1.3, 1.3, 1.3]}>
            {/* Fuselage */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.22, 0.24, 3.8, 10]} />
              {isFlir ? (
                <meshBasicMaterial color={flirWarm} />
              ) : (
                <meshStandardMaterial color="#64748b" roughness={0.75} metalness={0.2} />
              )}
            </mesh>
            {/* Optical seeker / gimbal nose */}
            <mesh position={[0, 0, 2.02]}>
              <sphereGeometry args={[0.23, 10, 10]} />
              <meshStandardMaterial color="#0f172a" roughness={0.2} metalness={0.6} />
            </mesh>
            {/* Front X-wings (4 fins at ±45°) */}
            <mesh position={[0, 0, 0.45]} rotation={[0, 0, Math.PI / 4]}>
              <boxGeometry args={[3.4, 0.06, 0.58]} />
              {bodyMat}
            </mesh>
            <mesh position={[0, 0, 0.45]} rotation={[0, 0, -Math.PI / 4]}>
              <boxGeometry args={[3.4, 0.06, 0.58]} />
              {bodyMat}
            </mesh>
            {/* Rear X-stabilizers (4 smaller fins at ±45°) */}
            <mesh position={[0, 0, -1.25]} rotation={[0, 0, Math.PI / 4]}>
              <boxGeometry args={[2.1, 0.05, 0.42]} />
              {darkMat}
            </mesh>
            <mesh position={[0, 0, -1.25]} rotation={[0, 0, -Math.PI / 4]}>
              <boxGeometry args={[2.1, 0.05, 0.42]} />
              {darkMat}
            </mesh>
            {/* Tail motor housing (warmest spot in FLIR) */}
            <mesh position={[0, 0, -1.95]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.18, 0.14, 0.35, 8]} />
              <meshBasicMaterial color={isFlir ? flirHot : '#334155'} />
            </mesh>
            {/* Spinning pusher propeller + blurred disc */}
            <group ref={propRef} position={[0, 0, -2.18]}>
              <mesh>
                <boxGeometry args={[1.15, 0.09, 0.03]} />
                <meshBasicMaterial color={isFlir ? flirWarm : '#1e293b'} />
              </mesh>
              <mesh>
                <ringGeometry args={[0.12, 0.58, 16]} />
                <meshBasicMaterial
                  color={isFlir ? flirWarm : '#94a3b8'}
                  transparent
                  opacity={0.32}
                  side={THREE.DoubleSide}
                />
              </mesh>
            </group>
          </group>
        )}
      </group>

      {/* Missile contrail / smoke trail (32 expanding puffs along actual trajectory) */}
      {weaponType === 'missile' && (
        <instancedMesh ref={trailRef} args={[undefined, undefined, trailCount]}>
          <dodecahedronGeometry args={[1, 1]} />
          <meshStandardMaterial
            color={isFlir ? (isBhot ? '#383d42' : '#d4dce4') : '#e2e8f0'}
            transparent
            opacity={0.34}
            roughness={1}
            depthWrite={false}
          />
        </instancedMesh>
      )}
    </>
  );
};

interface SamSite {
  x: number;
  z: number;
  samDelay: number;
  samFlightTime: number;
  isPrimaryInterceptor: boolean;
}

/**
 * Realistic Air Defense layer:
 * - 2-3 ground SAM/SPAAG launcher sites (placed outside water & buildings) with rotating radar & muzzle flashes.
 * - SPAAG (Pantsir / Gepard) bursts of thin elongated tracers oriented strictly along their flight vector with lead.
 * - SAM interceptors flying curved intercept paths toward the incoming projectile with dense sinuous smoke trails.
 * - Mid-air interception burst with flash, dark shrapnel smoke cloud, and falling burning debris.
 */
const AirDefenseTracersLayer: React.FC<{
  elapsedRef: React.MutableRefObject<number>;
  flightDuration: number;
  weaponType: 'fpv' | 'missile';
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  active: boolean;
  airburstIntercept: boolean;
  sceneContext: OsmSceneContext;
  terrainGrid: TerrainGrid | null;
  seed: number;
  sensorMode: SensorMode;
}> = ({
  elapsedRef,
  flightDuration,
  weaponType,
  approachAzimuthDeg,
  flightProfile,
  active,
  airburstIntercept,
  sceneContext,
  terrainGrid,
  seed,
  sensorMode,
}) => {
  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';

  // Pick 3 ground air defense sites outside water and buildings
  const sites = useMemo<SamSite[]>(() => {
    const baseAng = ((Math.abs(seed * 41.7) % 360) * Math.PI) / 180;
    const chosen: SamSite[] = [];
    const desiredCount = 3;

    for (let s = 0; s < desiredCount; s++) {
      let placed = false;
      for (let attempt = 0; attempt < 18; attempt++) {
        const ang = baseAng + (s * Math.PI * 2) / desiredCount + attempt * 0.22;
        const dist = 82 + ((s * 29 + attempt * 17) % 68);
        const sx = Math.cos(ang) * dist;
        const sz = Math.sin(ang) * dist;
        const inWaterPoly = sceneContext.waterPolygons.some((w) =>
          pointInPolygon(sx, sz, w.polygon)
        );
        const inBuilding = sceneContext.buildings.some((b) =>
          pointInPolygon(sx, sz, b.polygon)
        );
        const cell = terrainGrid?.getCellAt(sx, sz);
        if (inWaterPoly || inBuilding || cell === 'water') continue;

        chosen.push({
          x: sx,
          z: sz,
          samDelay: s === 0 ? 0.28 : s === 1 ? 0.44 : 0.62,
          samFlightTime: s === 0 ? 0.72 : 0.48,
          isPrimaryInterceptor: s === 0,
        });
        placed = true;
        break;
      }
      if (!placed) {
        const ang = baseAng + (s * Math.PI * 2) / desiredCount;
        chosen.push({
          x: Math.cos(ang) * 95,
          z: Math.sin(ang) * 95,
          samDelay: s === 0 ? 0.28 : s === 1 ? 0.44 : 0.62,
          samFlightTime: s === 0 ? 0.72 : 0.48,
          isPrimaryInterceptor: s === 0,
        });
      }
    }
    return chosen;
  }, [sceneContext.waterPolygons, sceneContext.buildings, terrainGrid, seed]);

  // Pre-generate SPAAG tracer bursts (thin 10-16m elongated bolts with slight spread)
  const tracerSpecs = useMemo(() => {
    const arr: Array<{
      siteIdx: number;
      fireProg: number;
      duration: number;
      length: number;
      spreadX: number;
      spreadY: number;
      spreadZ: number;
    }> = [];
    // 36 tracer rounds fired in rhythmic bursts during approach
    for (let i = 0; i < 36; i++) {
      const burstIdx = Math.floor(i / 6);
      const inBurst = i % 6;
      const fireProg = 0.14 + burstIdx * 0.135 + inBurst * 0.015;
      const siteIdx = burstIdx % 3;
      const h1 = Math.sin(i * 12.9898) * 43758.5453;
      const h2 = Math.sin(i * 78.233) * 19341.123;
      const h3 = Math.sin(i * 39.425) * 28471.719;
      const r1 = h1 - Math.floor(h1) - 0.5;
      const r2 = h2 - Math.floor(h2) - 0.5;
      const r3 = h3 - Math.floor(h3) - 0.5;
      arr.push({
        siteIdx,
        fireProg,
        duration: 0.19,
        length: 10 + (i % 5) * 1.5, // 10..16m elongated tracer
        spreadX: r1 * 18,
        spreadY: r2 * 12,
        spreadZ: r3 * 18,
      });
    }
    return arr;
  }, []);

  // Falling burning debris for airburst interception
  const airburstDebris = useMemo(() => {
    const arr = [];
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + (i % 4) * 0.3;
      const spd = 8 + (i % 7) * 4.5;
      arr.push({
        vx: Math.cos(ang) * spd,
        vy: 6 + (i % 5) * 4.2,
        vz: Math.sin(ang) * spd,
        size: 0.65 + (i % 4) * 0.35,
      });
    }
    return arr;
  }, []);

  const radarRefs = useRef<Array<THREE.Object3D | null>>([]);
  const flashRefs = useRef<Array<THREE.Mesh | null>>([]);
  const tracerInstRef = useRef<THREE.InstancedMesh>(null);
  const samMissileInstRef = useRef<THREE.InstancedMesh>(null);
  const samSmokeInstRef = useRef<THREE.InstancedMesh>(null);
  const airburstGroupRef = useRef<THREE.Group>(null);
  const airburstFlashRef = useRef<THREE.Mesh>(null);
  const airburstCloudRef = useRef<THREE.Group>(null);
  const airburstDebrisRef = useRef<THREE.InstancedMesh>(null);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const dirVec = useMemo(() => new THREE.Vector3(), []);
  const pA = useMemo(() => new THREE.Vector3(), []);
  const pB = useMemo(() => new THREE.Vector3(), []);
  const targetLead = useMemo(() => new THREE.Vector3(), []);
  const samStart = useMemo(() => new THREE.Vector3(), []);
  const samPos = useMemo(() => new THREE.Vector3(), []);
  const samNext = useMemo(() => new THREE.Vector3(), []);

  const smokePerSam = 28;
  const totalSamSmoke = 3 * smokePerSam;

  const evalSamPoint = (
    site: SamSite,
    u: number,
    interceptTarget: THREE.Vector3,
    siteIdx: number,
    out: THREE.Vector3
  ) => {
    const uc = Math.max(0, Math.min(1, u));
    samStart.set(site.x, 3.2, site.z);
    // Curved intercept path: steep initial vertical boost, then homing curve onto target
    const midX = THREE.MathUtils.lerp(samStart.x, interceptTarget.x, 0.32);
    const midY = Math.max(interceptTarget.y * 0.65, 58) + siteIdx * 6;
    const midZ = THREE.MathUtils.lerp(samStart.z, interceptTarget.z, 0.32);

    const inv = 1 - uc;
    const x = inv * inv * samStart.x + 2 * inv * uc * midX + uc * uc * interceptTarget.x;
    const y = inv * inv * samStart.y + 2 * inv * uc * midY + uc * uc * interceptTarget.y;
    const z = inv * inv * samStart.z + 2 * inv * uc * midZ + uc * uc * interceptTarget.z;

    // Subtle realistic aerodynamic weave / smoke sinuosity
    const weave = Math.sin(uc * Math.PI * 5 + siteIdx * 2.1) * 1.4 * Math.sin(uc * Math.PI);
    return out.set(x + weave, y, z - weave * 0.7);
  };

  useFrame((_, delta) => {
    if (!active) return;
    const t = elapsedRef.current;
    const progress = t / flightDuration;
    const postImpact = t - flightDuration;

    // 1. Rotate ground radar antennas & trigger ground launch/muzzle flashes
    sites.forEach((site, idx) => {
      const radar = radarRefs.current[idx];
      if (radar) radar.rotation.y += delta * (3.2 + idx * 0.6);

      const flash = flashRefs.current[idx];
      if (flash) {
        const samLaunchWindow =
          progress >= site.samDelay && progress <= site.samDelay + 0.065;
        const aaBurstWindow =
          progress > 0.14 &&
          progress < 0.98 &&
          Math.floor((progress - 0.14) / 0.135) % 3 === idx &&
          ((progress - 0.14) % 0.135) < 0.08;
        flash.visible = samLaunchWindow || aaBurstWindow;
        if (flash.visible) {
          const s = samLaunchWindow ? 2.4 : 0.8 + Math.sin(t * 90 + idx) * 0.35;
          flash.scale.setScalar(s);
        }
      }
    });

    // 2. SPAAG thin elongated tracers oriented strictly along flight vector with lead
    if (tracerInstRef.current) {
      for (let i = 0; i < tracerSpecs.length; i++) {
        const tr = tracerSpecs[i];
        const u = (progress - tr.fireProg) / tr.duration;
        if (u <= 0 || u >= 1.15 || progress > 1.05) {
          dummy.position.set(0, -500, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          tracerInstRef.current.setMatrixAt(i, dummy.matrix);
          continue;
        }
        const site = sites[tr.siteIdx % sites.length];
        // Aim with lead ahead of incoming target
        const leadProg = Math.min(1, tr.fireProg + tr.duration * 0.88);
        computeProjectilePosition(
          leadProg,
          weaponType,
          approachAzimuthDeg,
          flightProfile,
          airburstIntercept,
          targetLead
        );
        targetLead.x += tr.spreadX;
        targetLead.y = Math.max(12, targetLead.y + tr.spreadY);
        targetLead.z += tr.spreadZ;

        pA.set(site.x, 3.6, site.z);
        dirVec.subVectors(targetLead, pA).normalize();
        const dist = pA.distanceTo(targetLead);
        pB.copy(pA).addScaledVector(dirVec, dist * u);

        dummy.position.copy(pB);
        dummy.quaternion.setFromUnitVectors(upVec, dirVec);
        dummy.scale.set(0.24, tr.length, 0.24);
        dummy.updateMatrix();
        tracerInstRef.current.setMatrixAt(i, dummy.matrix);
      }
      tracerInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // 3. SAM interceptors + dense sinuous smoke trail particles
    if (samMissileInstRef.current && samSmokeInstRef.current) {
      for (let s = 0; s < sites.length; s++) {
        const site = sites[s];
        const rawU = (progress - site.samDelay) / site.samFlightTime;
        const hitProg = site.isPrimaryInterceptor
          ? 1.0
          : Math.min(0.96, site.samDelay + site.samFlightTime);

        // Compute intercept point on incoming target trajectory
        computeProjectilePosition(
          hitProg,
          weaponType,
          approachAzimuthDeg,
          flightProfile,
          airburstIntercept,
          targetLead
        );
        if (!site.isPrimaryInterceptor || !airburstIntercept) {
          // Non-intercepting SAM passes slightly near the target
          targetLead.x += (s === 1 ? 14 : -16);
          targetLead.y += 10;
          targetLead.z += (s === 1 ? -12 : 15);
        }

        const samVisible = rawU > 0 && rawU <= 1.0 && progress <= 1.0;
        if (samVisible) {
          evalSamPoint(site, rawU, targetLead, s, samPos);
          evalSamPoint(site, Math.min(1, rawU + 0.02), targetLead, s, samNext);
          dirVec.subVectors(samNext, samPos).normalize();
          dummy.position.copy(samPos);
          dummy.quaternion.setFromUnitVectors(upVec, dirVec);
          dummy.scale.set(0.36, 4.4, 0.36);
          dummy.updateMatrix();
          samMissileInstRef.current.setMatrixAt(s, dummy.matrix);
        } else {
          dummy.position.set(0, -500, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          samMissileInstRef.current.setMatrixAt(s, dummy.matrix);
        }

        // Dense white-grey sinuous smoke chain along the SAM's curved path
        const trailMaxU = Math.min(1, rawU);
        const fadeOut = Math.max(0, 1 - Math.max(0, postImpact) / 5.5);
        for (let k = 0; k < smokePerSam; k++) {
          const idx = s * smokePerSam + k;
          const frac = k / (smokePerSam - 1);
          if (trailMaxU <= 0.02 || frac > trailMaxU || fadeOut <= 0.02) {
            dummy.position.set(0, -500, 0);
            dummy.scale.setScalar(0.001);
            dummy.updateMatrix();
            samSmokeInstRef.current.setMatrixAt(idx, dummy.matrix);
            continue;
          }
          evalSamPoint(site, frac, targetLead, s, pA);
          const age = Math.max(0, rawU - frac);
          const puffR = (0.8 + age * 2.9) * (0.45 + 0.55 * fadeOut);
          const drift = Math.sin(k * 0.9 + t * 0.9) * age * 1.6;
          dummy.position.set(pA.x + drift, pA.y + age * 0.8, pA.z - drift * 0.6);
          dummy.rotation.set(k * 0.5, k * 0.8, 0);
          dummy.scale.setScalar(puffR);
          dummy.updateMatrix();
          samSmokeInstRef.current.setMatrixAt(idx, dummy.matrix);
        }
      }
      samMissileInstRef.current.instanceMatrix.needsUpdate = true;
      samSmokeInstRef.current.instanceMatrix.needsUpdate = true;
    }

    // 4. Airburst interception flash, dark shrapnel cloud, and falling burning debris
    if (airburstIntercept && airburstGroupRef.current) {
      const showBurst = postImpact >= 0 && postImpact < 7.5;
      airburstGroupRef.current.visible = showBurst;
      if (showBurst) {
        if (airburstFlashRef.current) {
          airburstFlashRef.current.visible = postImpact < 0.55;
          airburstFlashRef.current.scale.setScalar(1 + postImpact * 4.2);
        }
        if (airburstCloudRef.current) {
          const grow = 1 + postImpact * 0.45;
          airburstCloudRef.current.scale.setScalar(grow);
        }
        if (airburstDebrisRef.current) {
          const g = 18;
          for (let i = 0; i < airburstDebris.length; i++) {
            const d = airburstDebris[i];
            const x = d.vx * postImpact;
            const y = Math.max(-61.5, d.vy * postImpact - 0.5 * g * postImpact * postImpact);
            const z = d.vz * postImpact;
            dummy.position.set(x, y, z);
            dummy.rotation.set(postImpact * 4 + i, postImpact * 3, 0);
            dummy.scale.setScalar(d.size);
            dummy.updateMatrix();
            airburstDebrisRef.current.setMatrixAt(i, dummy.matrix);
          }
          airburstDebrisRef.current.instanceMatrix.needsUpdate = true;
        }
      }
    }
  });

  if (!active) return null;

  const hotColor = isFlir ? (isBhot ? '#050505' : '#ffffff') : '#fde047';
  const samHotColor = isFlir ? (isBhot ? '#050505' : '#ffffff') : '#fb923c';
  const smokeColor = isFlir ? (isBhot ? '#262b30' : '#dde3ea') : '#dbe2ea';
  const hullColor = isFlir ? (isBhot ? '#889098' : '#767e86') : '#465242';

  return (
    <group>
      {/* Ground SAM / SPAAG launcher positions with rotating radar & muzzle flash */}
      {sites.map((site, idx) => (
        <group key={idx} position={[site.x, 0, site.z]}>
          {/* Armored vehicle chassis */}
          <mesh position={[0, 1.1, 0]} castShadow receiveShadow>
            <boxGeometry args={[3.4, 1.9, 6.2]} />
            {isFlir ? (
              <meshBasicMaterial color={hullColor} />
            ) : (
              <meshStandardMaterial color={hullColor} roughness={0.88} />
            )}
          </mesh>
          {/* Turret & angled missile canisters */}
          <mesh position={[0, 2.55, -0.3]} castShadow>
            <boxGeometry args={[2.3, 1.15, 2.6]} />
            {isFlir ? (
              <meshBasicMaterial color={hullColor} />
            ) : (
              <meshStandardMaterial color="#3b4638" roughness={0.85} />
            )}
          </mesh>
          <mesh position={[1.45, 3.1, -0.2]} rotation={[0.62, 0, 0]}>
            <boxGeometry args={[0.65, 2.8, 0.75]} />
            {isFlir ? (
              <meshBasicMaterial color={hullColor} />
            ) : (
              <meshStandardMaterial color="#343d32" roughness={0.85} />
            )}
          </mesh>
          <mesh position={[-1.45, 3.1, -0.2]} rotation={[0.62, 0, 0]}>
            <boxGeometry args={[0.65, 2.8, 0.75]} />
            {isFlir ? (
              <meshBasicMaterial color={hullColor} />
            ) : (
              <meshStandardMaterial color="#343d32" roughness={0.85} />
            )}
          </mesh>
          {/* Rotating search radar antenna */}
          <group
            ref={(el) => {
              radarRefs.current[idx] = el;
            }}
            position={[0, 3.65, -0.5]}
          >
            <mesh position={[0, 0.35, 0]}>
              <cylinderGeometry args={[0.18, 0.24, 0.7, 6]} />
              <meshStandardMaterial color="#2c332d" roughness={0.8} />
            </mesh>
            <mesh position={[0, 0.85, 0]}>
              <boxGeometry args={[2.5, 0.75, 0.22]} />
              {isFlir ? (
                <meshBasicMaterial color={isBhot ? '#5e666e' : '#a4aeb8'} />
              ) : (
                <meshStandardMaterial color="#64748b" roughness={0.6} metalness={0.3} />
              )}
            </mesh>
          </group>
          {/* Ground launch / muzzle flash */}
          <mesh
            ref={(el) => {
              flashRefs.current[idx] = el;
            }}
            position={[0, 3.8, 0.6]}
            visible={false}
          >
            <sphereGeometry args={[1.6, 10, 10]} />
            <meshBasicMaterial color={hotColor} transparent opacity={0.9} />
          </mesh>
        </group>
      ))}

      {/* SPAAG elongated glowing tracers */}
      <instancedMesh ref={tracerInstRef} args={[undefined, undefined, tracerSpecs.length]}>
        <cylinderGeometry args={[0.55, 0.9, 1, 6]} />
        <meshBasicMaterial color={hotColor} />
      </instancedMesh>

      {/* SAM interceptor missiles */}
      <instancedMesh ref={samMissileInstRef} args={[undefined, undefined, sites.length]}>
        <cylinderGeometry args={[0.35, 0.85, 1, 6]} />
        <meshBasicMaterial color={samHotColor} />
      </instancedMesh>

      {/* Dense sinuous white-grey SAM smoke trails */}
      <instancedMesh ref={samSmokeInstRef} args={[undefined, undefined, totalSamSmoke]}>
        <dodecahedronGeometry args={[1, 1]} />
        <meshStandardMaterial
          color={smokeColor}
          transparent
          opacity={0.55}
          roughness={1}
          depthWrite={false}
        />
      </instancedMesh>

      {/* Mid-air interception burst (flash + dark shrapnel smoke cloud + falling burning debris) */}
      {airburstIntercept && (
        <group ref={airburstGroupRef} position={[0, 62, 0]} visible={false}>
          <mesh ref={airburstFlashRef}>
            <sphereGeometry args={[7.5, 14, 14]} />
            <meshBasicMaterial color={isFlir ? hotColor : '#fff7ed'} transparent opacity={0.92} />
          </mesh>
          <group ref={airburstCloudRef}>
            {[
              [0, 0, 0, 9.5],
              [6.5, 3.2, -4.1, 7.2],
              [-5.8, -2.5, 5.4, 7.8],
              [3.1, -4.2, 6.2, 6.4],
              [-4.2, 4.8, -5.2, 6.8],
            ].map(([cx, cy, cz, r], idx) => (
              <mesh key={idx} position={[cx, cy, cz]}>
                <dodecahedronGeometry args={[r, 1]} />
                <meshStandardMaterial
                  color={isFlir ? (isBhot ? '#181a1c' : '#e2e8f0') : '#2b3036'}
                  transparent
                  opacity={0.72}
                  roughness={1}
                />
              </mesh>
            ))}
          </group>
          <instancedMesh
            ref={airburstDebrisRef}
            args={[undefined, undefined, airburstDebris.length]}
          >
            <dodecahedronGeometry args={[1, 0]} />
            <meshBasicMaterial color={isFlir ? hotColor : '#f97316'} />
          </instancedMesh>
        </group>
      )}
    </group>
  );
};

interface SceneProps {
  impactLat: number;
  impactLng: number;
  weaponType: 'fpv' | 'missile';
  blastRadiusMeters: number;
  approachAzimuthDeg: number;
  flightProfile: FlightProfile;
  ewJammingIntensity: number;
  airDefenseTracers: boolean;
  airburstIntercept: boolean;
  sceneContext: OsmSceneContext;
  terrainGrid: TerrainGrid | null;
  isWaterImpact: boolean;
  sensorMode: SensorMode;
  zoomLevel: ZoomLevel;
  flightDuration: number;
  onTerrainAnalyzed: (grid: TerrainGrid) => void;
  onTelemetry: (t: {
    elapsed: number;
    tti: number;
    altitude: number;
    speed: number;
    signal: number;
    impacted: boolean;
    fpvFreeze: boolean;
    noSignal: boolean;
  }) => void;
  onCaptureSnapshots: (aerial: string | null, ground: string | null) => void;
  onAutoSwitchBda: () => void;
}

/**
 * Picks a ground-level eyewitness camera position 160-240m away at 4-10m altitude,
 * avoiding building interiors.
 */
function pickEyewitnessPosition(
  buildings: OsmBuilding[],
  terrainGrid: TerrainGrid | null,
  seed: number
): [number, number, number] {
  const baseAngle = ((Math.abs(seed * 73.1) % 360) * Math.PI) / 180;
  for (let attempt = 0; attempt < 16; attempt++) {
    const ang = baseAngle + (attempt * Math.PI) / 8;
    const dist = 175 + ((attempt * 29) % 60);
    const gx = Math.cos(ang) * dist;
    const gz = Math.sin(ang) * dist;
    const inBuilding = buildings.some((b) => pointInPolygon(gx, gz, b.polygon));
    if (inBuilding) continue;
    const cell = terrainGrid?.getCellAt(gx, gz);
    if (attempt < 10 && cell === 'water') continue;
    const gy = 5 + (attempt % 5) * 1.1; // 5..9.4m
    return [gx, gy, gz];
  }
  return [Math.cos(baseAngle) * 195, 6.5, Math.sin(baseAngle) * 195];
}

/**
 * Main Three.js simulation loop handling projectile flight, camera trajectories,
 * OrbitControls for post-impact BDA, shockwave shake, optical zoom, and dual snapshot capture.
 */
const StrikeSimulationCore: React.FC<SceneProps> = ({
  impactLat,
  impactLng,
  weaponType,
  blastRadiusMeters,
  approachAzimuthDeg,
  flightProfile,
  ewJammingIntensity,
  airDefenseTracers,
  airburstIntercept,
  sceneContext,
  terrainGrid,
  isWaterImpact,
  sensorMode,
  zoomLevel,
  flightDuration,
  onTerrainAnalyzed,
  onTelemetry,
  onCaptureSnapshots,
  onAutoSwitchBda,
}) => {
  const { camera, gl, scene } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const elapsedRef = useRef(0);
  const impactedRef = useRef(false);
  const bdaSwitchedRef = useRef(false);
  const bdaCamInitializedRef = useRef(false);
  const snapshotTakenRef = useRef(false);
  const lastUiSyncRef = useRef(0);
  const fpvFrozenRef = useRef(false);
  const fpvFrozenPosRef = useRef(new THREE.Vector3());
  const fpvFrozenQuatRef = useRef(new THREE.Quaternion());
  const projPosScratch = useMemo(() => new THREE.Vector3(), []);

  const [impactElapsed, setImpactElapsed] = useState(-1);

  const isFlir = sensorMode === 'flir_whot' || sensorMode === 'flir_bhot';
  const isBhot = sensorMode === 'flir_bhot';
  const seed = Math.abs(impactLat * 100 + impactLng * 37);

  const orbitEnabled = impactElapsed >= 0 && sensorMode !== 'fpv';

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    elapsedRef.current += dt;
    const t = elapsedRef.current;
    const progress = Math.min(1, t / flightDuration);
    const impacted = t >= flightDuration;

    if (impacted && !impactedRef.current) {
      impactedRef.current = true;
      if (weaponType === 'fpv') {
        soundEngine.playStaticBurst(1.1);
      }
      soundEngine.playExplosion();
    }

    const postImpact = impacted ? t - flightDuration : -1;
    if (impacted) {
      setImpactElapsed(postImpact);
    }

    // Auto switch FPV from 0.15s frozen frame + 1.5s NO SIGNAL to Satellite EO BDA at 1.65s
    if (weaponType === 'fpv' && postImpact >= 1.65 && !bdaSwitchedRef.current) {
      bdaSwitchedRef.current = true;
      onAutoSwitchBda();
    }

    // Smooth optical zoom FOV adjustment (1x = 55°, 2x = 28°, 4x = 14°)
    const targetFov = zoomLevel === 4 ? 14 : zoomLevel === 2 ? 28 : 55;
    if (camera instanceof THREE.PerspectiveCamera) {
      if (Math.abs(camera.fov - targetFov) > 0.08) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 8));
        camera.updateProjectionMatrix();
      }
    }

    // Compute projectile position along selected approachAzimuthDeg & flightProfile
    const endHeight = airburstIntercept ? 62 : 2;
    computeProjectilePosition(
      progress,
      weaponType,
      approachAzimuthDeg,
      flightProfile,
      airburstIntercept,
      projPosScratch
    );
    const curX = projPosScratch.x;
    const curY = projPosScratch.y;
    const curZ = projPosScratch.z;

    // Camera positioning
    if (sensorMode === 'fpv') {
      if (!impacted) {
        // Subtle high-frequency propeller micro-vibration only (no wild EW camera thrashing)
        const propVib = 0.09;
        camera.position.set(
          curX + Math.sin(t * 62) * propVib,
          curY + Math.cos(t * 74) * propVib,
          curZ + Math.sin(t * 51) * propVib * 0.5
        );
        camera.lookAt(0, endHeight, 0);
        fpvFrozenPosRef.current.copy(camera.position);
        fpvFrozenQuatRef.current.copy(camera.quaternion);
        fpvFrozenRef.current = false;
      } else {
        // Instant freeze on the last pre-impact frame — ZERO post-impact shake
        if (!fpvFrozenRef.current) {
          fpvFrozenRef.current = true;
        }
        camera.position.copy(fpvFrozenPosRef.current);
        camera.quaternion.copy(fpvFrozenQuatRef.current);
      }
    } else if (!impacted) {
      // Pre-impact surveillance orbit
      const orbitAngle = t * 0.14 + 0.6;
      const dist = 220;
      const camH = 225;
      camera.position.set(Math.cos(orbitAngle) * dist, camH, Math.sin(orbitAngle) * dist);
      camera.lookAt(0, 4, 0);
    } else {
      // Post-impact: initialize BDA camera position once so OrbitControls lets the user freely explore
      if (!bdaCamInitializedRef.current) {
        bdaCamInitializedRef.current = true;
        const initAngle = t * 0.14 + 0.6;
        camera.position.set(Math.cos(initAngle) * 185, 160, Math.sin(initAngle) * 185);
        camera.lookAt(0, 8, 0);
        if (controlsRef.current) {
          controlsRef.current.target.set(0, 8, 0);
          controlsRef.current.update();
        }
      }

      // Satellite / high-altitude UAV stays steady; only a barely perceptible micro-impulse at 4x zoom
      if (zoomLevel === 4 && postImpact >= 0 && postImpact < 0.3) {
        const decay = Math.pow(1 - postImpact / 0.3, 2);
        const amp = decay * 0.12;
        camera.position.x += Math.sin(postImpact * 64) * amp;
        camera.position.y += Math.cos(postImpact * 52) * amp;
      }
    }

    // Dual Snapshot Capture at ~2.2s post-impact (aerial BDA + ground-level eyewitness)
    if (postImpact >= 2.2 && !snapshotTakenRef.current && sensorMode !== 'fpv') {
      snapshotTakenRef.current = true;
      let aerialUrl: string | null = null;
      let groundUrl: string | null = null;
      try {
        // 1. Aerial BDA snapshot from current surveillance camera
        gl.render(scene, camera);
        const rawAerial = gl.domElement.toDataURL('image/jpeg', 0.86);
        if (rawAerial && rawAerial.length > 200) aerialUrl = rawAerial;

        // 2. Ground-level eyewitness snapshot (1-frame camera teleport & immediate restore)
        const savedPos = camera.position.clone();
        const savedQuat = camera.quaternion.clone();
        const savedFov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 55;

        const [gx, gy, gz] = pickEyewitnessPosition(sceneContext.buildings, terrainGrid, seed);
        camera.position.set(gx, gy, gz);
        if (camera instanceof THREE.PerspectiveCamera) {
          camera.fov = 52;
          camera.updateProjectionMatrix();
        }
        camera.lookAt(0, isWaterImpact ? 42 : 28, 0);
        gl.render(scene, camera);
        const rawGround = gl.domElement.toDataURL('image/jpeg', 0.86);
        if (rawGround && rawGround.length > 200) groundUrl = rawGround;

        // Immediately restore aerial camera
        camera.position.copy(savedPos);
        camera.quaternion.copy(savedQuat);
        if (camera instanceof THREE.PerspectiveCamera) {
          camera.fov = savedFov;
          camera.updateProjectionMatrix();
        }
        gl.render(scene, camera);
      } catch {
        // Ignore tainted canvas errors
      }
      onCaptureSnapshots(aerialUrl, groundUrl);
    }

    // Sync HUD telemetry ~20fps (snappy 0.15s freeze -> NO SIGNAL transition)
    if (t - lastUiSyncRef.current > 0.045) {
      lastUiSyncRef.current = t;
      const fpvFreeze =
        weaponType === 'fpv' && impacted && postImpact >= 0 && postImpact < 0.15 && sensorMode === 'fpv';
      const noSignal =
        weaponType === 'fpv' && impacted && postImpact >= 0.15 && postImpact < 1.65 && sensorMode === 'fpv';
      const ewPenalty = ewJammingIntensity * 46 * Math.min(1, progress * 1.4);
      const signal =
        weaponType === 'fpv'
          ? impacted
            ? 0
            : Math.max(4, Math.round(98 - progress * 72 - ewPenalty))
          : 99;
      onTelemetry({
        elapsed: t,
        tti: Math.max(0, flightDuration - t),
        altitude: impacted ? 0 : Math.round(curY),
        speed: impacted
          ? 0
          : weaponType === 'fpv'
            ? Math.round(92 + progress * 58)
            : Math.round(740 + progress * 180),
        signal,
        impacted,
        fpvFreeze,
        noSignal,
      });
    }
  });

  const bgColor = isFlir ? (isBhot ? '#d4d9df' : '#101317') : '#0b1017';
  const flirHotColor = isBhot ? '#050505' : '#ffffff';

  return (
    <>
      <color attach="background" args={[bgColor]} />
      <fog attach="fog" args={[bgColor, 340, 820]} />
      <ambientLight intensity={isFlir ? 0.9 : 0.65} />
      <directionalLight position={[140, 240, 120]} intensity={isFlir ? 0.4 : 1.35} castShadow />

      {orbitEnabled && (
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          minPolarAngle={0.18}
          maxPolarAngle={Math.PI / 2 - 0.08}
          minDistance={55}
          maxDistance={460}
          target={[0, 8, 0]}
        />
      )}

      <SatelliteGround
        lat={impactLat}
        lng={impactLng}
        waterPolygons={sceneContext.waterPolygons}
        forestPolygons={sceneContext.forestPolygons}
        isWaterImpact={isWaterImpact}
        sensorMode={sensorMode}
        onTerrainAnalyzed={onTerrainAnalyzed}
      />

      <BuildingsLayer
        buildings={sceneContext.buildings}
        terrainGrid={terrainGrid}
        impacted={impactElapsed >= 0}
        blastRadius={blastRadiusMeters}
        sensorMode={sensorMode}
      />

      <SpecialStructuresLayer
        structures={sceneContext.specialStructures}
        impacted={impactElapsed >= 0}
        blastRadius={blastRadiusMeters}
        sensorMode={sensorMode}
      />

      <TreesInstancedLayer
        sceneContext={sceneContext}
        terrainGrid={terrainGrid}
        impactLat={impactLat}
        isWaterImpact={isWaterImpact}
        impacted={impactElapsed >= 0}
        blastRadius={blastRadiusMeters}
        sensorMode={sensorMode}
        seed={seed}
      />

      {/* Detailed 3D missile / X-wing UAV model + contrail smoke chain */}
      <ProjectileWithTrail
        elapsedRef={elapsedRef}
        flightDuration={flightDuration}
        weaponType={weaponType}
        approachAzimuthDeg={approachAzimuthDeg}
        flightProfile={flightProfile}
        airburstIntercept={airburstIntercept}
        sensorMode={sensorMode}
      />

      {/* Target ground reticle before impact */}
      {impactElapsed < 0 && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.35, 0]}>
          <ringGeometry args={[7, 8.5, 32]} />
          <meshBasicMaterial
            color={isFlir ? flirHotColor : '#ef4444'}
            transparent
            opacity={0.75}
          />
        </mesh>
      )}

      <AirDefenseTracersLayer
        elapsedRef={elapsedRef}
        flightDuration={flightDuration}
        weaponType={weaponType}
        approachAzimuthDeg={approachAzimuthDeg}
        flightProfile={flightProfile}
        active={airDefenseTracers || airburstIntercept}
        airburstIntercept={airburstIntercept}
        sceneContext={sceneContext}
        terrainGrid={terrainGrid}
        seed={seed}
        sensorMode={sensorMode}
      />

      {!airburstIntercept &&
        sensorMode !== 'fpv' &&
        (isWaterImpact ? (
          <WaterImpactEffects
            impactElapsed={impactElapsed}
            blastRadius={blastRadiusMeters}
            sensorMode={sensorMode}
          />
        ) : (
          <LandExplosionEffects
            impactElapsed={impactElapsed}
            blastRadius={blastRadiusMeters}
            sensorMode={sensorMode}
          />
        ))}
    </>
  );
};

const BIOME_LABELS: Record<OsmSceneContext['dominantBiome'], string> = {
  water: 'АКВАТОРИЯ',
  urban: 'ГОРОДСКАЯ ЗАСТРОЙКА',
  airfield: 'АЭРОДРОМ',
  industrial: 'ПРОМЗОНА / ОБЪЕКТ',
  forest: 'ЛЕСНОЙ МАССИВ',
  desert: 'ПУСТЫНЯ / СТЕПЬ',
  rural: 'ОТКРЫТАЯ МЕСТНОСТЬ',
};

export const StrikeScene3D: React.FC = () => {
  const {
    phase,
    mission,
    strikeData,
    ammo,
    selectedFaction,
    unreadCount,
    setStrikeSnapshots,
    enterFogOfWar,
    returnForReattack,
    togglePhone,
    setDebrief,
    setErrorMessage,
  } = useGameStore();

  const [sceneContext, setSceneContext] = useState<OsmSceneContext>(EMPTY_SCENE_CONTEXT);
  const [contextLoading, setContextLoading] = useState(true);
  const [terrainGrid, setTerrainGrid] = useState<TerrainGrid | null>(null);
  const [sensorMode, setSensorMode] = useState<SensorMode>(
    strikeData?.weapon.cameraMode === 'fpv' ? 'fpv' : 'eo'
  );
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>(1);
  const [telemetry, setTelemetry] = useState({
    elapsed: 0,
    tti: strikeData?.weapon.id === 'fpv' ? 7 : 6,
    altitude: 150,
    speed: 110,
    signal: 98,
    impacted: false,
    fpvFreeze: false,
    noSignal: false,
  });
  const [debriefLoading, setDebriefLoading] = useState(false);

  const flightDuration = strikeData?.weapon.id === 'fpv' ? 7.2 : 6.0;

  // Fetch rich OSM scene context & start flight audio
  useEffect(() => {
    if (!strikeData) return;
    setSensorMode(strikeData.weapon.cameraMode === 'fpv' ? 'fpv' : 'eo');
    setZoomLevel(1);
    setTerrainGrid(null);
    setSceneContext(EMPTY_SCENE_CONTEXT);
    setContextLoading(true);

    if (strikeData.weapon.id === 'fpv') {
      soundEngine.playFpvBuzz(flightDuration);
    } else {
      soundEngine.playMissileWhoosh(flightDuration);
    }

    let cancelled = false;
    fetchOsmSceneContext(strikeData.impactLat, strikeData.impactLng, 420)
      .then((ctx) => {
        if (!cancelled) {
          setSceneContext(ctx);
          setContextLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSceneContext(EMPTY_SCENE_CONTEXT);
          setContextLoading(false);
        }
      });

    return () => {
      cancelled = true;
      soundEngine.stopContinuous();
    };
  }, [strikeData?.missionId, strikeData?.strikeIndex]);

  // Transition from 'strike' to 'fog_of_war' ~2.5s after impact
  useEffect(() => {
    if (phase === 'strike' && telemetry.impacted) {
      const t = setTimeout(() => {
        enterFogOfWar();
      }, 2500);
      return () => clearTimeout(t);
    }
  }, [phase, telemetry.impacted, enterFogOfWar]);

  if (!strikeData || !mission) return null;

  const isWaterImpact =
    terrainGrid?.centerType === 'water' || sceneContext.dominantBiome === 'water';

  const handleDebrief = async () => {
    setDebriefLoading(true);
    try {
      const debrief = await requestDebrief(mission.missionId);
      setDebrief(debrief);
    } catch (err) {
      setErrorMessage(`Ошибка завершения миссии: ${(err as Error).message}`);
    } finally {
      setDebriefLoading(false);
    }
  };

  const accent = selectedFaction?.hudAccent || '#10b981';
  const remainingAmmo = ammo.fpv + ammo.missile;
  const staticOpacity =
    sensorMode === 'fpv' && telemetry.fpvFreeze
      ? 0.82
      : sensorMode === 'fpv' && !telemetry.impacted
        ? Math.min(
            0.86,
            Math.max(0.06, (100 - telemetry.signal) / 120 + strikeData.ewJammingIntensity * 0.48)
          )
        : 0;

  return (
    <div className="c4-brackets relative flex-1 w-full h-full bg-[#090b0c] overflow-hidden">
      {/* 3D WebGL Canvas (no CSS FLIR invert hack — honest shader/material FLIR!) */}
      <div className="w-full h-full">
        <Canvas
          key={`${strikeData.missionId}-${strikeData.strikeIndex}`}
          shadows
          gl={{ preserveDrawingBuffer: true, antialias: true }}
          camera={{ fov: 55, near: 0.5, far: 1500, position: [180, 180, 180] }}
        >
          <StrikeSimulationCore
            impactLat={strikeData.impactLat}
            impactLng={strikeData.impactLng}
            weaponType={strikeData.weapon.id}
            blastRadiusMeters={strikeData.weapon.blastRadiusMeters}
            approachAzimuthDeg={strikeData.approachAzimuthDeg}
            flightProfile={strikeData.flightProfile}
            ewJammingIntensity={strikeData.ewJammingIntensity}
            airDefenseTracers={strikeData.airDefenseTracers}
            airburstIntercept={strikeData.airburstIntercept}
            sceneContext={sceneContext}
            terrainGrid={terrainGrid}
            isWaterImpact={isWaterImpact}
            sensorMode={sensorMode}
            zoomLevel={zoomLevel}
            flightDuration={flightDuration}
            onTerrainAnalyzed={setTerrainGrid}
            onTelemetry={setTelemetry}
            onCaptureSnapshots={setStrikeSnapshots}
            onAutoSwitchBda={() => setSensorMode('eo')}
          />
        </Canvas>
      </div>

      {/* Scanlines & FPV analog noise */}
      <div className="pointer-events-none absolute inset-0 scanlines opacity-35" />
      {staticOpacity > 0 && (
        <div
          className="pointer-events-none absolute inset-0 vhs-static"
          style={{ opacity: staticOpacity }}
        />
      )}

      {/* FPV "NO SIGNAL" Screen on Contact */}
      {telemetry.noSignal && (
        <div className="absolute inset-0 z-30 bg-[#090b0c]/95 vhs-static flex flex-col items-center justify-center gap-3">
          <div className="px-6 py-3 bg-[#090b0c]/90 border-2 border-[#c93b3b] rounded-[2px] c4-heading text-2xl md:text-3xl font-bold tracking-[0.25em] text-[#c93b3b] animate-pulse">
            NO SIGNAL
          </div>
          <div className="font-mono text-xs text-[#7f8d99]">
            ПОТЕРЯ ВИДЕОКАНАЛА БПЛА // ПЕРЕКЛЮЧЕНИЕ НА СПУТНИК BDA...
          </div>
        </div>
      )}

      {/* Center Reticle */}
      {!telemetry.noSignal && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative w-32 h-32">
            <div className="absolute top-0 left-0 w-4 h-4 border-t border-l border-[#dce3e8]/65" />
            <div className="absolute top-0 right-0 w-4 h-4 border-t border-r border-[#dce3e8]/65" />
            <div className="absolute bottom-0 left-0 w-4 h-4 border-b border-l border-[#dce3e8]/65" />
            <div className="absolute bottom-0 right-0 w-4 h-4 border-b border-r border-[#dce3e8]/65" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-1.5 h-1.5 bg-[#c93b3b]" />
            </div>
            {sensorMode === 'fpv' && !telemetry.impacted && (
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-px bg-[#4ca674]/75" />
            )}
          </div>
        </div>
      )}

      {/* Top-Left Telemetry HUD */}
      <div className="pointer-events-none absolute top-4 left-4 z-20 space-y-1.5 font-mono text-xs">
        <div className="px-3 py-1.5 rounded-[2px] bg-[#090b0c]/85 border border-[#242c33] flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-[#4ca674] animate-pulse" />
          <span className="font-semibold text-[#dce3e8]">
            {sensorMode === 'fpv'
              ? 'FPV ANALOG LINK 5.8GHz'
              : sensorMode === 'flir_whot'
                ? 'FLIR // WHOT (WHITE-HOT)'
                : sensorMode === 'flir_bhot'
                  ? 'FLIR // BHOT (BLACK-HOT)'
                  : 'SATELLITE EO // BDA CAM'}
          </span>
          {zoomLevel > 1 && (
            <span className="px-1.5 py-0.5 rounded-[2px] bg-[#1f1a10] border border-[#d49a2a]/60 text-[#d49a2a] text-[10px] tabular-nums">
              {zoomLevel}x OPT
            </span>
          )}
        </div>

        <div className="px-3 py-2 rounded-[2px] bg-[#090b0c]/80 border border-[#242c33] text-[11px] text-[#7f8d99] space-y-0.5 tabular-nums">
          <div>
            ОРУЖИЕ: <span className="text-[#dce3e8]">{strikeData.weapon.name}</span>
          </div>
          <div>
            ТОЧКА УДАРА:{' '}
            <span className="text-[#d49a2a]">
              {strikeData.impactLat.toFixed(5)}°N, {strikeData.impactLng.toFixed(5)}°E
            </span>
          </div>
          <div>
            ЛАНДШАФТ:{' '}
            <span className="text-[#dce3e8]">
              {contextLoading
                ? 'Анализ OSM...'
                : isWaterImpact
                  ? 'АКВАТОРИЯ (ВОДА)'
                  : `${BIOME_LABELS[sceneContext.dominantBiome]} (${sceneContext.buildings.length} зд.)`}
            </span>
          </div>
          <div>
            КУРС / ПРОФИЛЬ:{' '}
            <span className="text-[#dce3e8]">
              {String(strikeData.approachAzimuthDeg).padStart(3, '0')}° ·{' '}
              {strikeData.flightProfile === 'low_altitude' ? 'НИЗКОВЫСОТНЫЙ' : 'ПИКИРОВАНИЕ'}
            </span>
          </div>
          {strikeData.ewJammingIntensity > 0 && (
            <div className="text-[#c93b3b] font-semibold flex items-center gap-1 animate-pulse">
              <ShieldAlert className="w-3.5 h-3.5" />
              ПОМЕХИ РЭБ ({Math.round(strikeData.ewJammingIntensity * 100)}%)
            </div>
          )}
          {strikeData.airDefenseTracers && (
            <div className="text-[#c93b3b] font-semibold flex items-center gap-1">
              <ShieldAlert className="w-3.5 h-3.5" />
              ОБНАРУЖЕНА РАБОТА ПВО В СЕКТОРЕ
            </div>
          )}
          {telemetry.impacted && sensorMode !== 'fpv' && (
            <div className="text-[10px] text-[#4e5b66] pt-0.5">
              ЛКМ — вращать BDA · Колесо — зум
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Flight Telemetry & TTI */}
      <div className="pointer-events-none absolute top-4 right-4 z-20 font-mono text-xs text-right space-y-1.5 tabular-nums">
        <div
          className={`px-3.5 py-2 rounded-[2px] border font-bold text-sm ${
            telemetry.impacted
              ? 'bg-[#2a1212]/90 border-[#c93b3b] text-[#dce3e8]'
              : 'bg-[#090b0c]/85 border-[#d49a2a] text-[#d49a2a]'
          }`}
        >
          {telemetry.impacted ? (
            <span className="flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-[#c93b3b]" />
              {strikeData.airburstIntercept
                ? 'ПЕРЕХВАТ ПВО (ВОЗДУШНЫЙ ПОДРЫВ)'
                : isWaterImpact
                  ? 'ВЗРЫВ НА ВОДЕ ЗАФИКСИРОВАН'
                  : 'ДЕТОНАЦИЯ ЗАФИКСИРОВАНА'}
            </span>
          ) : (
            <span>TTI: T-{telemetry.tti.toFixed(1)}s</span>
          )}
        </div>

        <div className="px-3 py-2 rounded-[2px] bg-[#090b0c]/80 border border-[#242c33] text-[11px] text-[#dce3e8] space-y-0.5">
          <div>
            <span className="text-[#7f8d99]">ALT:</span> {telemetry.altitude} m
          </div>
          <div>
            <span className="text-[#7f8d99]">SPD:</span> {telemetry.speed} km/h
          </div>
          {sensorMode === 'fpv' && (
            <>
              <div>
                <span className="text-[#7f8d99]">BAT:</span>{' '}
                {(15.4 - telemetry.elapsed * 0.08).toFixed(1)}V
              </div>
              <div className={telemetry.signal < 40 ? 'text-[#c93b3b]' : 'text-[#4ca674]'}>
                RSSI: {telemetry.signal}%
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Controls: Camera Switcher, Optical Zoom & Fog of War / Debrief Actions */}
      <div className="absolute bottom-4 left-4 right-4 z-20 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Camera Mode Switcher */}
          <div className="flex items-center gap-1 bg-[#101417]/95 border border-[#242c33] rounded-[2px] p-1">
            <button
              onClick={() => setSensorMode('eo')}
              className={`px-2.5 py-1.5 rounded-[2px] border font-mono text-[11px] flex items-center gap-1.5 transition-colors ${
                sensorMode === 'eo'
                  ? 'bg-[#122019] border-[#4ca674] text-[#4ca674] font-semibold'
                  : 'border-transparent text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>EO</span>
            </button>

            <button
              onClick={() => setSensorMode('flir_whot')}
              className={`px-2.5 py-1.5 rounded-[2px] border font-mono text-[11px] flex items-center gap-1.5 transition-colors ${
                sensorMode === 'flir_whot'
                  ? 'bg-[#1f1a10] border-[#d49a2a] text-[#d49a2a] font-semibold'
                  : 'border-transparent text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
            >
              <Thermometer className="w-3.5 h-3.5" />
              <span>FLIR WHOT</span>
            </button>

            <button
              onClick={() => setSensorMode('flir_bhot')}
              className={`px-2.5 py-1.5 rounded-[2px] border font-mono text-[11px] flex items-center gap-1.5 transition-colors ${
                sensorMode === 'flir_bhot'
                  ? 'bg-[#dce3e8] border-[#dce3e8] text-[#090b0c] font-semibold'
                  : 'border-transparent text-[#7f8d99] hover:text-[#dce3e8]'
              }`}
            >
              <Thermometer className="w-3.5 h-3.5" />
              <span>FLIR BHOT</span>
            </button>

            {!telemetry.impacted && (
              <button
                onClick={() => setSensorMode('fpv')}
                className={`px-2.5 py-1.5 rounded-[2px] border font-mono text-[11px] flex items-center gap-1.5 transition-colors ${
                  sensorMode === 'fpv'
                    ? 'bg-[#161b1f] border-[#394652] text-[#dce3e8] font-semibold'
                    : 'border-transparent text-[#7f8d99] hover:text-[#dce3e8]'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>FPV</span>
              </button>
            )}
          </div>

          {/* Optical Zoom Controls (1x / 2x / 4x) */}
          {sensorMode !== 'fpv' && (
            <div className="flex items-center gap-1 bg-[#101417]/95 border border-[#242c33] rounded-[2px] p-1 tabular-nums">
              <ZoomIn className="w-3.5 h-3.5 text-[#7f8d99] mx-1" />
              {([1, 2, 4] as const).map((z) => (
                <button
                  key={z}
                  onClick={() => setZoomLevel(z)}
                  className={`px-2.5 py-1.5 rounded-[2px] border font-mono text-[11px] transition-colors ${
                    zoomLevel === z
                      ? 'bg-[#1f1a10] border-[#d49a2a] text-[#d49a2a] font-semibold'
                      : 'border-transparent text-[#7f8d99] hover:text-[#dce3e8]'
                  }`}
                >
                  {z}x
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Fog of War, Re-attack & Debrief Buttons (appear after impact) */}
        {telemetry.impacted && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => togglePhone(true)}
              className="relative px-3.5 py-2 rounded-[2px] bg-[#101417]/95 hover:bg-[#161b1f] border border-[#4ca674] font-mono text-xs font-semibold text-[#4ca674] flex items-center gap-2 transition-colors"
            >
              <Smartphone className="w-4 h-4" />
              <span>OSINT-ПАБЛИКИ</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-[2px] bg-[#c93b3b] text-[#dce3e8] text-[10px] tabular-nums">
                  +{unreadCount}
                </span>
              )}
            </button>

            {phase === 'fog_of_war' && remainingAmmo > 0 && (
              <button
                onClick={returnForReattack}
                className="px-3.5 py-2 rounded-[2px] bg-[#161b1f] hover:border-[#394652] border border-[#242c33] font-mono text-xs font-semibold text-[#dce3e8] flex items-center gap-2 transition-colors tabular-nums"
              >
                <RotateCcw className="w-4 h-4 text-[#d49a2a]" />
                <span>ДОРАЗВЕДКА И ПОВТОРНЫЙ УДАР (БК: {remainingAmmo})</span>
              </button>
            )}

            <button
              disabled={debriefLoading}
              onClick={handleDebrief}
              className="px-3.5 py-2 rounded-[2px] bg-[#d49a2a] hover:bg-[#e0a838] font-mono text-xs font-bold text-[#090b0c] flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {debriefLoading ? 'ЗАГРУЗКА...' : 'ЗАВЕРШИТЬ РАЗБОР (DEBRIEF)'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
