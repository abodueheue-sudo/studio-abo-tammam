import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FlipHorizontal2,
  Printer,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  Timer,
} from 'lucide-react';

interface CameraViewProps {
  onUseInWorkspace: (dataUrl: string) => void;
  onSendToQuickPrint: (dataUrl: string) => void;
  onNotify: (type: 'info' | 'success' | 'warning' | 'error', message: string) => void;
}

export const CameraView: React.FC<CameraViewProps> = ({
  onUseInWorkspace,
  onSendToQuickPrint,
  onNotify,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirror, setMirror] = useState(true);
  const [timerSec, setTimerSec] = useState<0 | 3 | 5>(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setIsReady(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('المتصفح الحالي لا يدعم الوصول المباشر إلى الكاميرا.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setIsReady(true);
    } catch {
      setCameraError(
        'تعذر فتح الكاميرا. يرجى التأكد من منح صلاحية الكاميرا للمتصفح أو توصيل كاميرا فعالة.'
      );
    }
  }, [facingMode, stopCamera]);

  useEffect(() => {
    if (!capturedUrl) {
      startCamera();
    }
    return () => {
      stopCamera();
    };
  }, [capturedUrl, startCamera, stopCamera]);

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    if (mirror && facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
    stopCamera();
    setCapturedUrl(dataUrl);
    onNotify('success', 'تم التقاط الصورة بنجاح.');
  }, [facingMode, mirror, onNotify, stopCamera]);

  const handleCaptureClick = () => {
    if (timerSec === 0) {
      captureFrame();
      return;
    }
    setCountdown(timerSec);
  };

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      captureFrame();
      return;
    }
    const id = window.setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(id);
  }, [countdown, captureFrame]);

  return (
    <div className="mx-auto max-w-[1100px] px-3 sm:px-5 py-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#15171C] p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <div>
            <h1 className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-50">
              كاميرا الاستوديو المباشرة
            </h1>
            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              التقط صورة شخصية متوازنة باستخدام دليل الوجه والكتفين، ثم أرسلها للتركيب أو الطباعة مباشرة.
            </p>
          </div>

          {!capturedUrl && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                }
                className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <SwitchCamera className="h-3.5 w-3.5" />
                <span>{facingMode === 'user' ? 'كاميرا أمامية' : 'كاميرا خلفية'}</span>
              </button>

              <button
                type="button"
                onClick={() => setMirror((v) => !v)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  mirror
                    ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                    : 'border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                }`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span>انعكاس المرآة</span>
              </button>

              <button
                type="button"
                onClick={() => setTimerSec((t) => (t === 0 ? 3 : t === 3 ? 5 : 0))}
                className="flex items-center gap-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <Timer className="h-3.5 w-3.5 text-amber-600" />
                <span>المؤقت: {timerSec === 0 ? 'فوري' : `${timerSec} ثوانٍ`}</span>
              </button>
            </div>
          )}
        </div>

        {/* Camera / Preview Viewport */}
        <div className="relative mx-auto max-w-[680px] aspect-[4/3] rounded-xl overflow-hidden bg-zinc-950 border border-zinc-800 flex items-center justify-center">
          {capturedUrl ? (
            <img
              src={capturedUrl}
              alt="الصورة الملتقطة"
              className="w-full h-full object-contain bg-black"
            />
          ) : cameraError ? (
            <div className="p-6 text-center max-w-sm">
              <Camera className="mx-auto h-10 w-10 text-zinc-500 mb-3" />
              <p className="text-sm font-semibold text-zinc-200">{cameraError}</p>
              <button
                type="button"
                onClick={startCamera}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>إعادة المحاولة</span>
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  mirror && facingMode === 'user' ? '-scale-x-100' : ''
                }`}
              />
              {/* Face & shoulders alignment SVG overlay */}
              <svg
                viewBox="0 0 400 300"
                className="pointer-events-none absolute inset-0 w-full h-full"
                aria-hidden="true"
              >
                <ellipse
                  cx="200"
                  cy="115"
                  rx="56"
                  ry="72"
                  fill="none"
                  stroke="#F59E0B"
                  strokeOpacity="0.6"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                />
                <path
                  d="M96 290 C108 220 148 196 200 196 C252 196 292 220 304 290"
                  fill="none"
                  stroke="#F59E0B"
                  strokeOpacity="0.5"
                  strokeWidth="2"
                  strokeDasharray="6 6"
                />
              </svg>

              {countdown !== null && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                  <span className="font-mono-num text-7xl font-extrabold text-amber-400 drop-shadow-lg">
                    {countdown}
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {!capturedUrl ? (
            <button
              type="button"
              disabled={!isReady || countdown !== null}
              onClick={handleCaptureClick}
              className="flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 px-7 py-3 text-sm font-bold text-white shadow-sm disabled:opacity-45 cursor-pointer"
            >
              <Camera className="h-5 w-5" />
              <span>{countdown !== null ? `جاري الالتقاط (${countdown})...` : 'التقاط الصورة'}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onUseInWorkspace(capturedUrl)}
                className="flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-700 px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
              >
                <Check className="h-4 w-4" />
                <span>اعتماد في مساحة العمل (صورة الشخص)</span>
              </button>
              <button
                type="button"
                onClick={() => onSendToQuickPrint(capturedUrl)}
                className="flex items-center gap-2 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-5 py-2.5 text-xs font-bold hover:opacity-90 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>طباعة مباشرة (4R)</span>
              </button>
              <button
                type="button"
                onClick={() => setCapturedUrl(null)}
                className="flex items-center gap-2 rounded-lg border border-zinc-300 dark:border-zinc-700 px-4 py-2.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>إعادة الالتقاط</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
