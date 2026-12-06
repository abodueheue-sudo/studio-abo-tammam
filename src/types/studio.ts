export type LayerId = 'person' | 'outfit';

export type AppSection = 'workspace' | 'quick-print' | 'camera' | 'projects';

export type StudioBackground = 'white' | 'blue' | 'gray' | 'transparent' | string;

export interface LayerTransform {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  flipX: boolean;
}

export interface LayerFilters {
  brightness: number; // 50..150 (100 default)
  contrast: number;   // 50..150 (100 default)
  saturation: number; // 0..200 (100 default)
  sharpness: number;  // 0..100 (0 default)
}

export interface LayerCrop {
  x: number;      // normalized 0..1
  y: number;      // normalized 0..1
  width: number;  // normalized 0..1
  height: number; // normalized 0..1
}

export interface StudioLayer {
  id: LayerId;
  name: string;
  src: string | null;
  originalSrc?: string | null;
  processingState?: {
    bgRemoved?: boolean;
    qualityEnhanced?: boolean;
  };
  naturalWidth: number;
  naturalHeight: number;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  transform: LayerTransform;
  filters: LayerFilters;
  crop: LayerCrop | null;
}

export interface StudioSnapshot {
  personLayer: StudioLayer;
  outfitLayer: StudioLayer;
  background: StudioBackground;
}

export interface StudioProject {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  canvasWidth: number;
  canvasHeight: number;
  background: StudioBackground;
  personLayer: StudioLayer;
  outfitLayer: StudioLayer;
  thumbnailDataUrl?: string;
}

export interface OutfitTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  collarYRatio: number; // relative anchor for neck alignment
  dataUrl: string;
  isCustom?: boolean;
}

export type PrintQualityId = 'draft' | 'standard' | 'high' | 'ultra';

export interface SmartBlendResponse {
  neckCenterXRatio: number;
  neckBaseYRatio: number;
  shoulderWidthRatio: number;
  headTiltDeg: number;
  personBrightness: number;
  personContrast: number;
  personSaturation: number;
  summaryAr: string;
}

export interface BackgroundRemovalPlan {
  subjectYmin: number;
  subjectXmin: number;
  subjectYmax: number;
  subjectXmax: number;
  faceYmin: number;
  faceXmin: number;
  faceYmax: number;
  faceXmax: number;
  torsoYmin: number;
  torsoXmin: number;
  torsoYmax: number;
  torsoXmax: number;
  bgR: number;
  bgG: number;
  bgB: number;
  colorTolerance: number;
  foregroundGrid16?: number[];
  summaryAr: string;
}
