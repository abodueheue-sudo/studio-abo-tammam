import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Crop as CropIcon, X } from 'lucide-react';
import {
  LayerCrop,
  LayerId,
  StudioBackground,
  StudioLayer,
} from '../types/studio';
import {
  buildProcessedLayerCanvas,
  resolveBackgroundColor,
} from '../utils/imageProcessing';

interface WorkspaceCanvasProps {
  canvasWidth: number;
  canvasHeight: number;
  background: StudioBackground;
  personLayer: StudioLayer;
  outfitLayer: StudioLayer;
  personImg: HTMLImageElement | null;
  outfitImg: HTMLImageElement | null;
  selectedLayerId: LayerId;
  onSelectLayer: (id: LayerId) => void;
  onChangeLayerLive: (id: LayerId, updater: (layer: StudioLayer) => StudioLayer) => void;
  onCommitHistory: () => void;
  showGuideOverlay: boolean;
  cropModeLayerId: LayerId | null;
  onFinishCrop: (id: LayerId, crop: LayerCrop | null) => void;
  onCancelCrop: () => void;
}

type DragMode =
  | { kind: 'none' }
  | {
      kind: 'move';
      layerId: LayerId;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'scale';
      layerId: LayerId;
      centerX: number;
      centerY: number;
      startDist: number;
      origScale: number;
    }
  | {
      kind: 'rotate';
      layerId: LayerId;
      centerX: number;
      centerY: number;
      startAngle: number;
      origRotation: number;
    };

export const WorkspaceCanvas: React.FC<WorkspaceCanvasProps> = ({
  canvasWidth,
  canvasHeight,
  background,
  personLayer,
  outfitLayer,
  personImg,
  outfitImg,
  selectedLayerId,
  onSelectLayer,
  onChangeLayerLive,
  onCommitHistory,
  showGuideOverlay,
  cropModeLayerId,
  onFinishCrop,
  onCancelCrop,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragMode>({ kind: 'none' });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);

  // Local crop box state when cropModeLayerId is active (0..1 normalized to currently displayed image)
  const [cropRect, setCropRect] = useState<LayerCrop>({
    x: 0.08,
    y: 0.08,
    width: 0.84,
    height: 0.84,
  });
  const [cropDragHandle, setCropDragHandle] = useState<string | null>(null);
  const cropDragStartRef = useRef<{
    clientX: number;
    clientY: number;
    rect: LayerCrop;
  } | null>(null);

  useEffect(() => {
    if (cropModeLayerId) {
      setCropRect({ x: 0.08, y: 0.08, width: 0.84, height: 0.84 });
    }
  }, [cropModeLayerId]);

  // Cache processed canvases (filters/crops) so drag/move runs at 60fps without recomputing sharpen every frame
  const processedPerson = useMemo(() => {
    if (!personImg) return null;
    return buildProcessedLayerCanvas(personLayer, personImg, 1400);
  }, [
    personImg,
    personLayer.filters,
    personLayer.crop,
  ]);

  const processedOutfit = useMemo(() => {
    if (!outfitImg) return null;
    return buildProcessedLayerCanvas(outfitLayer, outfitImg, 1400);
  }, [
    outfitImg,
    outfitLayer.filters,
    outfitLayer.crop,
  ]);

  const getLayerMetrics = useCallback(
    (layer: StudioLayer, processed: HTMLCanvasElement | null) => {
      if (!processed) return null;
      const baseFitScale = Math.min(
        (canvasWidth * 0.72) / processed.width,
        (canvasHeight * 0.72) / processed.height
      );
      const w = processed.width * baseFitScale * layer.transform.scale;
      const h = processed.height * baseFitScale * layer.transform.scale;
      return { w, h };
    },
    [canvasWidth, canvasHeight]
  );

  // Convert pointer client coordinates to logical canvas coordinates
  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((clientX - rect.left) / rect.width) * canvasWidth,
        y: ((clientY - rect.top) / rect.height) * canvasHeight,
      };
    },
    [canvasWidth, canvasHeight]
  );

  // Draw the interactive canvas scene
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    const bgColor = resolveBackgroundColor(background);
    if (bgColor) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    }

    const ordered = [
      { layer: personLayer, processed: processedPerson },
      { layer: outfitLayer, processed: processedOutfit },
    ].sort((a, b) => a.layer.zIndex - b.layer.zIndex);

    for (const { layer, processed } of ordered) {
      if (!layer.visible || !processed) continue;
      const metrics = getLayerMetrics(layer, processed);
      if (!metrics) continue;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, layer.transform.opacity));
      ctx.translate(layer.transform.x, layer.transform.y);
      ctx.rotate((layer.transform.rotation * Math.PI) / 180);
      if (layer.transform.flipX) ctx.scale(-1, 1);
      ctx.drawImage(processed, -metrics.w / 2, -metrics.h / 2, metrics.w, metrics.h);
      ctx.restore();
    }

    // Subtle portrait studio alignment guides (doesn't appear in exports)
    if (showGuideOverlay && !cropModeLayerId) {
      ctx.save();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.34)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      // Vertical center axis
      ctx.beginPath();
      ctx.moveTo(canvasWidth / 2, 24);
      ctx.lineTo(canvasWidth / 2, canvasHeight - 24);
      ctx.stroke();

      // Face oval target guide
      ctx.beginPath();
      ctx.ellipse(canvasWidth / 2, canvasHeight * 0.34, canvasWidth * 0.16, canvasHeight * 0.19, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Shoulder collar horizontal reference
      ctx.beginPath();
      ctx.moveTo(canvasWidth * 0.22, canvasHeight * 0.62);
      ctx.lineTo(canvasWidth * 0.78, canvasHeight * 0.62);
      ctx.stroke();
      ctx.restore();
    }

    // Selection bounding box & interactive handles ONLY for selectedLayerId
    if (!cropModeLayerId) {
      const activeItem = ordered.find((o) => o.layer.id === selectedLayerId);
      if (activeItem && activeItem.layer.visible && activeItem.processed) {
        const { layer, processed } = activeItem;
        const metrics = getLayerMetrics(layer, processed);
        if (metrics) {
          ctx.save();
          ctx.translate(layer.transform.x, layer.transform.y);
          ctx.rotate((layer.transform.rotation * Math.PI) / 180);

          const hw = metrics.w / 2;
          const hh = metrics.h / 2;

          ctx.strokeStyle = layer.locked ? '#EF4444' : '#D97706';
          ctx.lineWidth = 2;
          ctx.setLineDash(layer.locked ? [5, 5] : []);
          ctx.strokeRect(-hw, -hh, metrics.w, metrics.h);
          ctx.setLineDash([]);

          if (!layer.locked) {
            // Corner scale handles
            const corners = [
              [-hw, -hh],
              [hw, -hh],
              [-hw, hh],
              [hw, hh],
            ];
            for (const [cx, cy] of corners) {
              ctx.fillStyle = '#FFFFFF';
              ctx.strokeStyle = '#D97706';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.arc(cx, cy, 8, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }

            // Top rotation handle
            const rotY = -hh - 34;
            ctx.beginPath();
            ctx.moveTo(0, -hh);
            ctx.lineTo(0, rotY);
            ctx.strokeStyle = '#D97706';
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.fillStyle = '#D97706';
            ctx.beginPath();
            ctx.arc(0, rotY, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          ctx.restore();
        }
      }
    }
  }, [
    canvasWidth,
    canvasHeight,
    background,
    personLayer,
    outfitLayer,
    processedPerson,
    processedOutfit,
    selectedLayerId,
    showGuideOverlay,
    cropModeLayerId,
    getLayerMetrics,
  ]);

  // Hit-testing helper: transforms canvas point into layer's local space and checks alpha
  const hitTestPoint = useCallback(
    (ptX: number, ptY: number) => {
      const candidates = [
        { layer: personLayer, processed: processedPerson },
        { layer: outfitLayer, processed: processedOutfit },
      ].sort((a, b) => b.layer.zIndex - a.layer.zIndex);

      // 1. First check handles of currently selected unlocked layer
      const active = candidates.find((c) => c.layer.id === selectedLayerId);
      if (active && active.layer.visible && !active.layer.locked && active.processed) {
        const metrics = getLayerMetrics(active.layer, active.processed);
        if (metrics) {
          const dx = ptX - active.layer.transform.x;
          const dy = ptY - active.layer.transform.y;
          const rad = (-active.layer.transform.rotation * Math.PI) / 180;
          const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
          const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
          const hw = metrics.w / 2;
          const hh = metrics.h / 2;

          // Rotation handle check
          if (Math.hypot(lx, ly - (-hh - 34)) <= 22) {
            return { hit: 'rotate' as const, layer: active.layer };
          }

          // Corner handles check
          const corners = [
            [-hw, -hh],
            [hw, -hh],
            [-hw, hh],
            [hw, hh],
          ];
          for (const [cx, cy] of corners) {
            if (Math.hypot(lx - cx, ly - cy) <= 22) {
              return { hit: 'scale' as const, layer: active.layer };
            }
          }
        }
      }

      // 2. Check opaque pixel hit or bounding box in top-to-bottom order
      for (const item of candidates) {
        const { layer, processed } = item;
        if (!layer.visible || !processed) continue;
        const metrics = getLayerMetrics(layer, processed);
        if (!metrics) continue;

        const dx = ptX - layer.transform.x;
        const dy = ptY - layer.transform.y;
        const rad = (-layer.transform.rotation * Math.PI) / 180;
        const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
        const ly = dx * Math.sin(rad) + dy * Math.cos(rad);

        if (Math.abs(lx) <= metrics.w / 2 && Math.abs(ly) <= metrics.h / 2) {
          // Sample pixel alpha on processed canvas so transparent parts pass through!
          const u = ((layer.transform.flipX ? -lx : lx) + metrics.w / 2) / metrics.w;
          const v = (ly + metrics.h / 2) / metrics.h;
          const px = Math.max(0, Math.min(processed.width - 1, Math.floor(u * processed.width)));
          const py = Math.max(0, Math.min(processed.height - 1, Math.floor(v * processed.height)));
          const pCtx = processed.getContext('2d');
          const alpha = pCtx ? pCtx.getImageData(px, py, 1, 1).data[3] : 255;
          if (alpha > 16) {
            return { hit: 'body' as const, layer };
          }
        }
      }

      return null;
    },
    [personLayer, outfitLayer, processedPerson, processedOutfit, selectedLayerId, getLayerMetrics]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (cropModeLayerId) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasCoords(e.clientX, e.clientY);
    activePointersRef.current.set(e.pointerId, pt);

    // Handle 2-finger pinch zoom on touch devices
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const activeLayer = selectedLayerId === 'person' ? personLayer : outfitLayer;
      if (!activeLayer.locked) {
        pinchStartRef.current = { dist, scale: activeLayer.transform.scale };
        dragRef.current = { kind: 'none' };
      }
      return;
    }

    const result = hitTestPoint(pt.x, pt.y);
    if (!result) return;

    const { hit, layer } = result;
    if (layer.id !== selectedLayerId) {
      onSelectLayer(layer.id);
    }

    if (layer.locked) return;

    if (hit === 'rotate') {
      const startAngle = Math.atan2(pt.y - layer.transform.y, pt.x - layer.transform.x);
      dragRef.current = {
        kind: 'rotate',
        layerId: layer.id,
        centerX: layer.transform.x,
        centerY: layer.transform.y,
        startAngle,
        origRotation: layer.transform.rotation,
      };
    } else if (hit === 'scale') {
      const startDist = Math.max(10, Math.hypot(pt.x - layer.transform.x, pt.y - layer.transform.y));
      dragRef.current = {
        kind: 'scale',
        layerId: layer.id,
        centerX: layer.transform.x,
        centerY: layer.transform.y,
        startDist,
        origScale: layer.transform.scale,
      };
    } else {
      dragRef.current = {
        kind: 'move',
        layerId: layer.id,
        startClientX: pt.x,
        startClientY: pt.y,
        origX: layer.transform.x,
        origY: layer.transform.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (cropModeLayerId) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, pt);
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / Math.max(10, pinchStartRef.current.dist);
      const nextScale = Math.max(0.15, Math.min(4, pinchStartRef.current.scale * ratio));
      onChangeLayerLive(selectedLayerId, (l) =>
        l.locked ? l : { ...l, transform: { ...l.transform, scale: Number(nextScale.toFixed(3)) } }
      );
      return;
    }

    const drag = dragRef.current;
    if (drag.kind === 'none') return;

    if (drag.kind === 'move') {
      const dx = pt.x - drag.startClientX;
      const dy = pt.y - drag.startClientY;
      onChangeLayerLive(drag.layerId, (l) => ({
        ...l,
        transform: {
          ...l.transform,
          x: Math.round(drag.origX + dx),
          y: Math.round(drag.origY + dy),
        },
      }));
    } else if (drag.kind === 'scale') {
      const dist = Math.max(10, Math.hypot(pt.x - drag.centerX, pt.y - drag.centerY));
      const nextScale = Math.max(0.15, Math.min(4, drag.origScale * (dist / drag.startDist)));
      onChangeLayerLive(drag.layerId, (l) => ({
        ...l,
        transform: { ...l.transform, scale: Number(nextScale.toFixed(3)) },
      }));
    } else if (drag.kind === 'rotate') {
      const angle = Math.atan2(pt.y - drag.centerY, pt.x - drag.centerX);
      const deltaDeg = ((angle - drag.startAngle) * 180) / Math.PI;
      let nextRot = Math.round(drag.origRotation + deltaDeg);
      if (nextRot > 180) nextRot -= 360;
      if (nextRot < -180) nextRot += 360;
      onChangeLayerLive(drag.layerId, (l) => ({
        ...l,
        transform: { ...l.transform, rotation: nextRot },
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2 && pinchStartRef.current) {
      pinchStartRef.current = null;
      onCommitHistory();
    }
    if (dragRef.current.kind !== 'none') {
      dragRef.current = { kind: 'none' };
      onCommitHistory();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (cropModeLayerId) return;
    const activeLayer = selectedLayerId === 'person' ? personLayer : outfitLayer;
    if (!activeLayer.src || activeLayer.locked) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.05 : 0.95;
    onChangeLayerLive(selectedLayerId, (l) => ({
      ...l,
      transform: {
        ...l.transform,
        scale: Number(Math.max(0.15, Math.min(4, l.transform.scale * factor)).toFixed(3)),
      },
    }));
  };

  // Interactive crop box handlers for cropModeLayerId
  const cropLayer = cropModeLayerId === 'person' ? personLayer : cropModeLayerId === 'outfit' ? outfitLayer : null;
  const cropImg = cropModeLayerId === 'person' ? personImg : cropModeLayerId === 'outfit' ? outfitImg : null;

  const startCropDrag = (handle: string, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setCropDragHandle(handle);
    cropDragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      rect: { ...cropRect },
    };
  };

  const moveCropDrag = (e: React.PointerEvent, containerEl: HTMLDivElement | null) => {
    if (!cropDragHandle || !cropDragStartRef.current || !containerEl) return;
    const box = containerEl.getBoundingClientRect();
    const dx = (e.clientX - cropDragStartRef.current.clientX) / box.width;
    const dy = (e.clientY - cropDragStartRef.current.clientY) / box.height;
    const orig = cropDragStartRef.current.rect;
    const minSize = 0.15;

    let { x, y, width, height } = orig;

    if (cropDragHandle === 'move') {
      x = Math.max(0, Math.min(1 - width, orig.x + dx));
      y = Math.max(0, Math.min(1 - height, orig.y + dy));
    } else {
      if (cropDragHandle.includes('l')) {
        const nextX = Math.max(0, Math.min(orig.x + orig.width - minSize, orig.x + dx));
        width = orig.width + (orig.x - nextX);
        x = nextX;
      }
      if (cropDragHandle.includes('r')) {
        width = Math.max(minSize, Math.min(1 - orig.x, orig.width + dx));
      }
      if (cropDragHandle.includes('t')) {
        const nextY = Math.max(0, Math.min(orig.y + orig.height - minSize, orig.y + dy));
        height = orig.height + (orig.y - nextY);
        y = nextY;
      }
      if (cropDragHandle.includes('b')) {
        height = Math.max(minSize, Math.min(1 - orig.y, orig.height + dy));
      }
    }

    setCropRect({ x, y, width, height });
  };

  const applyCropPreset = (ratioW: number, ratioH: number) => {
    if (!cropImg) return;
    const imgRatio = cropImg.naturalWidth / cropImg.naturalHeight;
    const targetRatio = ratioW / ratioH;
    let w = 0.85;
    let h = (w * imgRatio) / targetRatio;
    if (h > 0.85) {
      h = 0.85;
      w = (h * targetRatio) / imgRatio;
    }
    setCropRect({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      width: w,
      height: h,
    });
  };

  const handleConfirmCrop = () => {
    if (!cropModeLayerId || !cropLayer) return;
    // Combine with any existing crop on the layer
    const base = cropLayer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
    const combined: LayerCrop = {
      x: base.x + cropRect.x * base.width,
      y: base.y + cropRect.y * base.height,
      width: cropRect.width * base.width,
      height: cropRect.height * base.height,
    };
    onFinishCrop(cropModeLayerId, combined);
  };

  const cropContainerRef = useRef<HTMLDivElement | null>(null);

  return (
    <div className="relative flex items-center justify-center w-full h-full">
      <div
        className="relative w-full max-w-[540px] aspect-[3/4] rounded-xl overflow-hidden border border-zinc-300 dark:border-zinc-800 shadow-lg studio-checkerboard select-none"
      >
        <canvas
          ref={canvasRef}
          width={canvasWidth}
          height={canvasHeight}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="block w-full h-full touch-none cursor-grab active:cursor-grabbing"
        />

        {/* Empty state prompt when neither layer has an image */}
        {!personImg && !outfitImg && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <div className="rounded-xl bg-white/85 dark:bg-zinc-900/85 backdrop-blur-sm border border-zinc-200 dark:border-zinc-800 px-6 py-5 max-w-xs">
              <p className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
                منطقة تركيب الاستوديو
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                استورد صورة الشخص أو التقطها بالكاميرا، ثم اختر الزي الرسمي المناسب للبدء بالتركيب والطباعة.
              </p>
            </div>
          </div>
        )}

        {/* Interactive Crop Overlay */}
        {cropModeLayerId && cropImg && (
          <div className="absolute inset-0 z-30 flex flex-col bg-zinc-950/92 p-4">
            <div className="flex items-center justify-between gap-2 pb-3 text-white">
              <div className="flex items-center gap-2 text-xs font-bold">
                <CropIcon className="h-4 w-4 text-amber-400" />
                <span>قص طبقة: {cropLayer?.name}</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => applyCropPreset(3, 4)}
                  className="rounded px-2 py-1 text-[11px] bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                >
                  3:4
                </button>
                <button
                  type="button"
                  onClick={() => applyCropPreset(4, 5)}
                  className="rounded px-2 py-1 text-[11px] bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                >
                  4:5
                </button>
                <button
                  type="button"
                  onClick={() => applyCropPreset(1, 1)}
                  className="rounded px-2 py-1 text-[11px] bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                >
                  1:1
                </button>
                <button
                  type="button"
                  onClick={() => setCropRect({ x: 0.05, y: 0.05, width: 0.9, height: 0.9 })}
                  className="rounded px-2 py-1 text-[11px] bg-zinc-800 hover:bg-zinc-700 cursor-pointer"
                >
                  الكل
                </button>
              </div>
            </div>

            <div className="relative flex-1 flex items-center justify-center overflow-hidden">
              <div
                ref={cropContainerRef}
                onPointerMove={(e) => moveCropDrag(e, cropContainerRef.current)}
                onPointerUp={() => setCropDragHandle(null)}
                className="relative max-h-full max-w-full select-none touch-none"
                style={{
                  aspectRatio: `${cropImg.naturalWidth} / ${cropImg.naturalHeight}`,
                }}
              >
                <img
                  src={cropLayer?.src ?? ''}
                  alt="معاينة القص"
                  className="block w-full h-full object-contain pointer-events-none opacity-45"
                />
                {/* Active crop region */}
                <div
                  onPointerDown={(e) => startCropDrag('move', e)}
                  style={{
                    left: `${cropRect.x * 100}%`,
                    top: `${cropRect.y * 100}%`,
                    width: `${cropRect.width * 100}%`,
                    height: `${cropRect.height * 100}%`,
                  }}
                  className="absolute border-2 border-amber-400 bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] cursor-move"
                >
                  {/* Crop corner handles */}
                  {['tl', 'tr', 'bl', 'br'].map((pos) => (
                    <span
                      key={pos}
                      onPointerDown={(e) => startCropDrag(pos, e)}
                      className={`absolute h-4 w-4 rounded-full bg-white border-2 border-amber-500 ${
                        pos === 'tl'
                          ? '-top-2 -left-2 cursor-nwse-resize'
                          : pos === 'tr'
                          ? '-top-2 -right-2 cursor-nesw-resize'
                          : pos === 'bl'
                          ? '-bottom-2 -left-2 cursor-nesw-resize'
                          : '-bottom-2 -right-2 cursor-nwse-resize'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={onCancelCrop}
                className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>إلغاء</span>
              </button>
              <button
                type="button"
                onClick={() => onFinishCrop(cropModeLayerId, null)}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                إلغاء القص السابق
              </button>
              <button
                type="button"
                onClick={handleConfirmCrop}
                className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>تطبيق القص</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
