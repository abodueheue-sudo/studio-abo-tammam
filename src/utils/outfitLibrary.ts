import { OutfitTemplate } from '../types/studio';

interface GarmentPalette {
  jacket: string;
  jacketShade: string;
  lapel: string;
  shirt: string;
  tie?: string;
  tieAccent?: string;
  trimGold?: string;
  style: 'suit' | 'bisht' | 'labcoat' | 'blazer';
}

function renderGarmentPng(palette: GarmentPalette): string {
  const w = 800;
  const h = 760;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const neckTopY = 120;
  const shoulderY = 235;
  const bottomY = h;

  if (palette.style === 'bisht') {
    // Inner white thobe collar + placket
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - 108, neckTopY + 12);
    ctx.quadraticCurveTo(cx, neckTopY + 72, cx + 108, neckTopY + 12);
    ctx.lineTo(cx + 150, shoulderY + 60);
    ctx.lineTo(cx + 170, bottomY);
    ctx.lineTo(cx - 170, bottomY);
    ctx.lineTo(cx - 150, shoulderY + 60);
    ctx.closePath();
    ctx.fillStyle = palette.shirt;
    ctx.fill();

    // Thobe standing collar band
    ctx.beginPath();
    ctx.moveTo(cx - 98, neckTopY - 8);
    ctx.quadraticCurveTo(cx, neckTopY + 46, cx + 98, neckTopY - 8);
    ctx.lineTo(cx + 106, neckTopY + 34);
    ctx.quadraticCurveTo(cx, neckTopY + 86, cx - 106, neckTopY + 34);
    ctx.closePath();
    ctx.fillStyle = '#EAE9E4';
    ctx.fill();
    ctx.strokeStyle = '#CFCBC2';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Thobe center placket
    ctx.fillStyle = '#E2E0D8';
    ctx.fillRect(cx - 14, neckTopY + 54, 28, 260);
    ctx.strokeStyle = '#C9C5BC';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 14, neckTopY + 54, 28, 260);

    // Outer Bisht drape left & right
    const drawBishtSide = (dir: -1 | 1) => {
      const grad = ctx.createLinearGradient(cx, shoulderY, cx + dir * 360, bottomY);
      grad.addColorStop(0, palette.jacket);
      grad.addColorStop(1, palette.jacketShade);
      ctx.beginPath();
      ctx.moveTo(cx + dir * 102, neckTopY + 4);
      ctx.quadraticCurveTo(cx + dir * 240, shoulderY - 12, cx + dir * 365, shoulderY + 115);
      ctx.lineTo(cx + dir * 388, bottomY);
      ctx.lineTo(cx + dir * 48, bottomY);
      ctx.lineTo(cx + dir * 56, neckTopY + 120);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Gold Zari embroidery border
      ctx.beginPath();
      ctx.moveTo(cx + dir * 92, neckTopY + 6);
      ctx.lineTo(cx + dir * 54, neckTopY + 122);
      ctx.lineTo(cx + dir * 46, bottomY);
      ctx.lineWidth = 22;
      ctx.strokeStyle = palette.trimGold ?? '#C59B27';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx + dir * 92, neckTopY + 6);
      ctx.lineTo(cx + dir * 54, neckTopY + 122);
      ctx.lineTo(cx + dir * 46, bottomY);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#F5D67B';
      ctx.stroke();
    };

    drawBishtSide(-1);
    drawBishtSide(1);
    ctx.restore();
    return canvas.toDataURL('image/png');
  }

  // Formal Suit / Blazer / Labcoat
  // 1. Crisp Shirt V-zone (hollow above collar)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - 98, neckTopY + 4);
  ctx.quadraticCurveTo(cx, neckTopY + 66, cx + 98, neckTopY + 4);
  ctx.lineTo(cx + 128, shoulderY + 120);
  ctx.lineTo(cx, bottomY - 40);
  ctx.lineTo(cx - 128, shoulderY + 120);
  ctx.closePath();
  const shirtGrad = ctx.createLinearGradient(cx, neckTopY, cx, neckTopY + 420);
  shirtGrad.addColorStop(0, palette.shirt);
  shirtGrad.addColorStop(1, '#E4E4E7');
  ctx.fillStyle = shirtGrad;
  ctx.fill();

  // Shirt Collar wings
  const drawCollar = (dir: -1 | 1) => {
    ctx.beginPath();
    ctx.moveTo(cx + dir * 96, neckTopY);
    ctx.lineTo(cx + dir * 108, neckTopY + 44);
    ctx.lineTo(cx + dir * 24, neckTopY + 114);
    ctx.lineTo(cx + dir * 12, neckTopY + 62);
    ctx.closePath();
    ctx.fillStyle = palette.shirt;
    ctx.fill();
    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  drawCollar(-1);
  drawCollar(1);

  // 2. Tie (if suit)
  if (palette.tie) {
    // Tie knot
    ctx.beginPath();
    ctx.moveTo(cx - 24, neckTopY + 62);
    ctx.lineTo(cx + 24, neckTopY + 62);
    ctx.lineTo(cx + 16, neckTopY + 106);
    ctx.lineTo(cx - 16, neckTopY + 106);
    ctx.closePath();
    ctx.fillStyle = palette.tie;
    ctx.fill();

    // Tie blade
    ctx.beginPath();
    ctx.moveTo(cx - 15, neckTopY + 106);
    ctx.lineTo(cx + 15, neckTopY + 106);
    ctx.lineTo(cx + 34, neckTopY + 410);
    ctx.lineTo(cx, neckTopY + 455);
    ctx.lineTo(cx - 34, neckTopY + 410);
    ctx.closePath();
    const tieGrad = ctx.createLinearGradient(cx - 30, neckTopY + 106, cx + 30, neckTopY + 440);
    tieGrad.addColorStop(0, palette.tie);
    tieGrad.addColorStop(0.5, palette.tieAccent ?? palette.tie);
    tieGrad.addColorStop(1, palette.tie);
    ctx.fillStyle = tieGrad;
    ctx.fill();

    // Subtle tie highlight stripe
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 12, neckTopY + 180);
    ctx.lineTo(cx + 18, neckTopY + 150);
    ctx.moveTo(cx - 18, neckTopY + 260);
    ctx.lineTo(cx + 22, neckTopY + 225);
    ctx.stroke();
  }

  // 3. Jacket / Blazer / Labcoat shoulders & body
  const bodyGrad = ctx.createLinearGradient(cx - 320, shoulderY, cx + 320, bottomY);
  bodyGrad.addColorStop(0, palette.jacket);
  bodyGrad.addColorStop(0.5, palette.jacketShade);
  bodyGrad.addColorStop(1, palette.jacket);

  const drawJacketHalf = (dir: -1 | 1) => {
    ctx.beginPath();
    ctx.moveTo(cx + dir * 98, neckTopY + 4);
    ctx.quadraticCurveTo(cx + dir * 235, shoulderY - 18, cx + dir * 360, shoulderY + 110);
    ctx.lineTo(cx + dir * 384, bottomY);
    ctx.lineTo(cx + dir * 2, bottomY);
    ctx.lineTo(cx + dir * 2, neckTopY + 385);
    ctx.lineTo(cx + dir * 102, neckTopY + 135);
    ctx.closePath();
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Soft shoulder shading
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Lapel
    ctx.beginPath();
    ctx.moveTo(cx + dir * 98, neckTopY + 4);
    ctx.lineTo(cx + dir * 165, neckTopY + 150);
    ctx.lineTo(cx + dir * 130, neckTopY + 178);
    ctx.lineTo(cx + dir * 155, neckTopY + 205);
    ctx.lineTo(cx + dir * 4, neckTopY + 392);
    ctx.lineTo(cx + dir * 92, neckTopY + 128);
    ctx.closePath();
    ctx.fillStyle = palette.lapel;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  drawJacketHalf(-1);
  drawJacketHalf(1);

  // Pocket square / breast pocket detail
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(cx + 158, neckTopY + 332);
  ctx.lineTo(cx + 216, neckTopY + 318);
  ctx.lineTo(cx + 234, neckTopY + 344);
  ctx.lineTo(cx + 158, neckTopY + 344);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = palette.lapel;
  ctx.fillRect(cx + 150, neckTopY + 342, 92, 12);

  // Subtle jacket buttons
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, neckTopY + 445, 11, 0, Math.PI * 2);
  ctx.arc(cx, neckTopY + 555, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return canvas.toDataURL('image/png');
}

let cachedTemplates: OutfitTemplate[] | null = null;

export function getBuiltInOutfits(): OutfitTemplate[] {
  if (cachedTemplates) return cachedTemplates;

  cachedTemplates = [
    {
      id: 'suit-black-burgundy',
      name: 'بدلة رسمية سوداء',
      category: 'بدلات رسمية',
      description: 'بدلة سوداء كلاسيكية مع قميص أبيض وربطة عنق عنابية',
      collarYRatio: 0.22,
      dataUrl: renderGarmentPng({
        style: 'suit',
        jacket: '#18181B',
        jacketShade: '#27272A',
        lapel: '#111113',
        shirt: '#FAFAFA',
        tie: '#7F1D1D',
        tieAccent: '#991B1B',
      }),
    },
    {
      id: 'suit-navy-royal',
      name: 'بدلة كحلية رسمية',
      category: 'بدلات رسمية',
      description: 'بدلة كحلية داكنة مع ربطة عنق زرقاء أنيقة',
      collarYRatio: 0.22,
      dataUrl: renderGarmentPng({
        style: 'suit',
        jacket: '#172554',
        jacketShade: '#1E3A8A',
        lapel: '#0F172A',
        shirt: '#FFFFFF',
        tie: '#1D4ED8',
        tieAccent: '#2563EB',
      }),
    },
    {
      id: 'bisht-gold-thobe',
      name: 'ثوب وبشت ملكي',
      category: 'أزياء خليجية',
      description: 'ثوب أبيض ناصع مع بشت أسود مطرز بخيوط ذهبية',
      collarYRatio: 0.20,
      dataUrl: renderGarmentPng({
        style: 'bisht',
        jacket: '#121215',
        jacketShade: '#1E1E24',
        lapel: '#121215',
        shirt: '#F8F8F6',
        trimGold: '#D97706',
      }),
    },
    {
      id: 'blazer-charcoal-open',
      name: 'بليزر رمادي عصري',
      category: 'إطلالة عصرية',
      description: 'بليزر رمادي داكن بياقة مفتوحة بدون ربطة عنق',
      collarYRatio: 0.22,
      dataUrl: renderGarmentPng({
        style: 'blazer',
        jacket: '#334155',
        jacketShade: '#475569',
        lapel: '#1E293B',
        shirt: '#F8FAFC',
      }),
    },
    {
      id: 'labcoat-medical',
      name: 'معطف طبي / أكاديمي',
      category: 'مهني وأكاديمي',
      description: 'معطف أبيض رسمي مع قميص سماوي وربطة داكنة',
      collarYRatio: 0.22,
      dataUrl: renderGarmentPng({
        style: 'labcoat',
        jacket: '#F4F4F5',
        jacketShade: '#E4E4E7',
        lapel: '#FFFFFF',
        shirt: '#EFF6FF',
        tie: '#1E293B',
        tieAccent: '#334155',
      }),
    },
    {
      id: 'blazer-emerald-formal',
      name: 'بليزر أنيق رسمي',
      category: 'أزياء رسمية',
      description: 'بليزر داكن أنيق مناسب للصور الرسمية والوظيفية',
      collarYRatio: 0.22,
      dataUrl: renderGarmentPng({
        style: 'blazer',
        jacket: '#1E1B4B',
        jacketShade: '#312E81',
        lapel: '#13113A',
        shirt: '#FFFFFF',
      }),
    },
  ];

  return cachedTemplates;
}
