import { Platform } from 'react-native';
import QRCode from 'qrcode';
import {
  OptikBlok,
  OptikSablon,
  getEffectiveBubbleParams,
  getPaperDimensions,
  syncAutoBlockSizes,
} from '../types/optik';

export interface MiniOptikParams {
  kitapcik: string; // 'A' | 'B' | 'C' | 'D'
  soruSayisi: number; // 1..150 (>50 ise tam A4 optik)
  secenekSayisi?: 4 | 5;
  ogrenciNoEklensin?: boolean;
  noHane: number; // 0 (yok) veya 2..10
  soruSutun: 1 | 2 | 3 | 4 | 5;
  balonCapMm: number; // 2.0..7.0
  yatayBoslukMm: number; // 0.2..5.0
  duseyBoslukMm: number; // 0.2..5.0
  cevapAnahtari: string; // e.g. 'ABCDE...'
  baslik?: string;
  herkesOkusun?: boolean;
  olusturanKullaniciAdi?: string;
  okumaAdresi?: string;
  logoBase64?: string | null;
}

export interface DecodedMiniOptikQr extends MiniOptikParams {
  rawPrefix: 'MGTQ1';
  izinModu: 'ALL' | 'USR';
  olusturanKullaniciAdi: string;
  isLegacyLayout?: boolean;
}

const SECRET_KEY = 'MGT_OPTIK_2026_KEY';
const QR_PREFIX = 'MGTQ1:';

function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const arr = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0xff;
  return arr;
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 =
    typeof btoa !== 'undefined'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  if (typeof atob !== 'undefined') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function encodeMiniOptikQr(params: MiniOptikParams): string {
  const kit = (params.kitapcik || 'A').toUpperCase().slice(0, 1);
  const soru = Math.max(1, Math.min(150, Math.round(params.soruSayisi || 1)));
  const secenek = params.secenekSayisi === 4 ? 4 : 5;
  const noEklensin = params.ogrenciNoEklensin !== false && params.noHane !== 0;
  const noHane = noEklensin ? Math.max(2, Math.min(10, Math.round(params.noHane || 5))) : 0;
  const sutun = Math.max(1, Math.min(5, Math.round(params.soruSutun || 2)));
  const cap = Math.max(2.0, Math.min(7.0, params.balonCapMm || 4.9));
  const yatay = Math.max(0.2, Math.min(5.0, params.yatayBoslukMm || 1.3));
  const dusey = Math.max(0.2, Math.min(5.0, params.duseyBoslukMm || 1.1));
  const key =
    soru <= 50
      ? (params.cevapAnahtari || '')
          .toUpperCase()
          .replace(/[^A-E ]/g, '')
          .slice(0, soru)
      : '';
  const izinModu = params.herkesOkusun ? 'ALL' : 'USR';
  const creator = (params.olusturanKullaniciAdi || '')
    .replace(/\|/g, '')
    .trim()
    .slice(0, 40);

  const plain = `${kit}|${soru}|${secenek}|${noHane}|${sutun}|${cap.toFixed(1)}|${yatay.toFixed(1)}|${dusey.toFixed(1)}|${key}|${izinModu}|${creator}`;
  const plainBytes = utf8ToBytes(plain);
  const keyBytes = utf8ToBytes(SECRET_KEY);

  // 1-byte checksum + XOR şifreleme
  let sum = 0;
  for (let i = 0; i < plainBytes.length; i++) sum = (sum + plainBytes[i]) & 0xff;
  const out = new Uint8Array(plainBytes.length + 1);
  out[0] = sum ^ keyBytes[0];
  for (let i = 0; i < plainBytes.length; i++) {
    out[i + 1] = plainBytes[i] ^ keyBytes[(i + 1) % keyBytes.length] ^ sum;
  }
  return `${QR_PREFIX}${bytesToBase64Url(out)}`;
}

export function decodeMiniOptikQr(qrText: string): DecodedMiniOptikQr | null {
  try {
    const trimmed = (qrText || '').trim();
    if (!trimmed.startsWith(QR_PREFIX)) return null;
    const raw = base64UrlToBytes(trimmed.slice(QR_PREFIX.length));
    if (raw.length < 10) return null;

    const keyBytes = utf8ToBytes(SECRET_KEY);
    const sum = raw[0] ^ keyBytes[0];
    const plainBytes = new Uint8Array(raw.length - 1);
    let check = 0;
    for (let i = 0; i < plainBytes.length; i++) {
      plainBytes[i] = raw[i + 1] ^ keyBytes[(i + 1) % keyBytes.length] ^ sum;
      check = (check + plainBytes[i]) & 0xff;
    }
    if (check !== sum) return null;

    const parts = bytesToUtf8(plainBytes).split('|');
    if (parts.length < 9) return null;
    const soruSayisi = Math.max(1, Math.min(150, parseInt(parts[1], 10) || 20));
    const secenekSayisi = parseInt(parts[2], 10) === 4 ? 4 : 5;
    const rawNoHane = parseInt(parts[3], 10);
    const ogrenciNoEklensin = rawNoHane !== 0;
    const noHane = ogrenciNoEklensin ? Math.max(2, Math.min(10, rawNoHane || 5)) : 0;
    const sutunRaw = Math.max(1, Math.min(5, parseInt(parts[4], 10) || 2));
    const soruSutun = sutunRaw as 1 | 2 | 3 | 4 | 5;
    const balonCapMm = Math.max(2.0, Math.min(7.0, parseFloat(parts[5]) || 4.9));
    const yatayBoslukMm = Math.max(0.2, Math.min(5.0, parseFloat(parts[6]) || 1.3));
    const duseyBoslukMm = Math.max(0.2, Math.min(5.0, parseFloat(parts[7]) || 1.1));
    const cevapAnahtari = (parts[8] || '').toUpperCase().slice(0, soruSayisi);
    const izinRaw = (parts[9] || 'ALL').trim().toUpperCase();
    const izinModu: 'ALL' | 'USR' = izinRaw === 'USR' ? 'USR' : 'ALL';
    const olusturanKullaniciAdi = (parts[10] || '').trim();
    const isLegacyLayout = parts.length < 10;

    return {
      rawPrefix: 'MGTQ1',
      kitapcik: (parts[0] || 'A').toUpperCase().slice(0, 1),
      soruSayisi,
      secenekSayisi,
      ogrenciNoEklensin,
      noHane,
      soruSutun,
      balonCapMm,
      yatayBoslukMm,
      duseyBoslukMm,
      cevapAnahtari,
      herkesOkusun: izinModu === 'ALL',
      izinModu,
      olusturanKullaniciAdi,
      isLegacyLayout,
    };
  } catch {
    return null;
  }
}

export function fitMiniOptikMetrics(params: MiniOptikParams): MiniOptikParams {
  const soruSayisi = Math.max(1, Math.min(150, Math.round(params.soruSayisi || 20)));
  const secenekSayisi = params.secenekSayisi === 4 ? 4 : 5;
  const ogrenciNoEklensin = params.ogrenciNoEklensin !== false && params.noHane !== 0;
  const noHane = ogrenciNoEklensin ? Math.max(2, Math.min(10, Math.round(params.noHane || 5))) : 0;
  const soruSutun = Math.max(1, Math.min(5, Math.round(params.soruSutun || 2))) as 1 | 2 | 3 | 4 | 5;
  let cap = Math.max(2.0, Math.min(7.0, params.balonCapMm || 4.9));
  let yatay = Math.max(0.2, Math.min(5.0, params.yatayBoslukMm || 1.3));
  let dusey = Math.max(0.2, Math.min(5.0, params.duseyBoslukMm || 1.1));

  const actualCols = Math.min(soruSutun, soruSayisi);
  const wMm = 210;
  // Sağda QR (min 38mm) + varsa solda no + orta soru sütunları toplam genişlik <= 196mm olmalı
  const minQrMm = 38;
  const noOverheadMm = ogrenciNoEklensin ? 3.0 + 3.5 : 0;
  const fixedOverheadMm = noOverheadMm + actualCols * 8.0 + Math.max(0, actualCols - 1) * 2.0 + minQrMm + 11.0;
  const availForStepsMm = Math.max(20, wMm - fixedOverheadMm);
  const stepCount = noHane + actualCols * secenekSayisi;
  const maxStepX = availForStepsMm / Math.max(1, stepCount);
  if (cap + yatay > maxStepX) {
    const ratio = maxStepX / (cap + yatay);
    cap = Number(Math.max(2.2, cap * ratio).toFixed(1));
    yatay = Number(Math.max(0.3, yatay * ratio).toFixed(1));
  }

  // Tam A4 optikte (50+ soru) dikey sığma kontrolü (297mm yükseklik - marjin)
  if (soruSayisi > 50) {
    const perCol = Math.ceil(soruSayisi / actualCols);
    const maxAvailHeightMm = 258; // 297 - üst/alt paylar
    const maxStepY = maxAvailHeightMm / Math.max(1, perCol);
    if (cap + dusey > maxStepY) {
      const ratioY = maxStepY / (cap + dusey);
      cap = Number(Math.max(2.2, cap * ratioY).toFixed(1));
      dusey = Number(Math.max(0.3, dusey * ratioY).toFixed(1));
    }
  }

  return {
    ...params,
    soruSayisi,
    secenekSayisi,
    ogrenciNoEklensin,
    noHane,
    soruSutun,
    balonCapMm: cap,
    yatayBoslukMm: yatay,
    duseyBoslukMm: dusey,
  };
}

export function computeMiniOptikHeightMm(
  soruSayisi: number,
  soruSutun: number,
  capMm: number,
  duseyMm: number,
  ogrenciNoEklensin: boolean = true
): number {
  if (soruSayisi > 50) {
    return 297; // Tam A4 sayfa
  }
  const perCol = Math.ceil(Math.max(1, soruSayisi) / Math.max(1, soruSutun));
  const stepYMm = capMm + duseyMm;
  const qHeightMm = 6.5 + perCol * stepYMm;
  const noHeightMm = ogrenciNoEklensin ? 12.0 + 10 * stepYMm : 0;
  const needed = Math.max(qHeightMm, noHeightMm, 72) + 12.0;
  return Math.round(Math.max(84, Math.min(148, needed)));
}

export function computeMiniOptikQuestionColumns(
  soruSayisi: number,
  soruSutun: number,
  secenekSayisi: number,
  noHane: number,
  stepXMm: number,
  wMm = 210.0
): {
  noX: number;
  noW: number;
  qrX: number;
  qrW: number;
  columns: { colIndex: number; qStart: number; count: number; x: number; w: number }[];
} {
  const hasNo = noHane > 0;
  const noX = 0.025;
  const noWidthMm = hasNo ? 3.0 + noHane * stepXMm : 0;
  const noW = hasNo ? noWidthMm / wMm : 0;

  const perCol = Math.ceil(soruSayisi / soruSutun);
  const rawCols: { colIndex: number; qStart: number; count: number }[] = [];
  let qCursor = 1;
  for (let c = 0; c < soruSutun && qCursor <= soruSayisi; c++) {
    const countInCol = Math.min(perCol, soruSayisi - qCursor + 1);
    rawCols.push({ colIndex: c, qStart: qCursor, count: countInCol });
    qCursor += countInCol;
  }
  const actualCols = Math.max(1, rawCols.length);

  const colWidthMm = 8.0 + secenekSayisi * stepXMm;
  const eachColW = colWidthMm / wMm;

  const leftStart = hasNo ? noX + noW + 3.5 / wMm : 0.025;
  const minGap = 2.5 / wMm;
  const gap = Math.min(0.022, Math.max(minGap, (0.72 - leftStart - actualCols * eachColW) / Math.max(1, actualCols + 1)));
  const totalColsWidth = actualCols * eachColW + Math.max(0, actualCols - 1) * gap;

  const firstColX = leftStart;
  const colsEnd = firstColX + totalColsWidth;

  // Kalan sağ boşluğun tamamını QR kod ve bilgi kartına ver (az sütunda otomatik büyük QR!)
  const qrX = Number(Math.min(0.80, Math.max(colsEnd + 0.02, 0.34)).toFixed(4));
  const qrW = Number(Math.max(0.175, 0.975 - qrX).toFixed(4));

  const columns = rawCols.map((rc, idx) => ({
    ...rc,
    x: Number((firstColX + idx * (eachColW + gap)).toFixed(4)),
    w: Number(eachColW.toFixed(4)),
  }));

  return {
    noX,
    noW: Number(noW.toFixed(4)),
    qrX,
    qrW,
    columns,
  };
}

export function buildMiniOptikSablon(params: MiniOptikParams & { isLegacyLayout?: boolean }): OptikSablon {
  const isLegacy = Boolean(params.isLegacyLayout);
  const fitted = isLegacy
    ? {
        ...params,
        soruSayisi: Math.max(1, Math.min(50, Math.round(params.soruSayisi || 20))),
        secenekSayisi: (params.secenekSayisi === 4 ? 4 : 5) as 4 | 5,
        noHane: Math.max(2, Math.min(10, Math.round(params.noHane || 5))),
        soruSutun: Math.max(1, Math.min(5, Math.round(params.soruSutun || 2))) as 1 | 2 | 3 | 4 | 5,
        balonCapMm: Math.max(2.0, Math.min(7.0, params.balonCapMm || 3.8)),
        yatayBoslukMm: Math.max(0.2, Math.min(5.0, params.yatayBoslukMm || 1.0)),
        duseyBoslukMm: Math.max(0.2, Math.min(5.0, params.duseyBoslukMm || 0.8)),
      }
    : fitMiniOptikMetrics(params);
  const soruSayisi = fitted.soruSayisi;
  const secenekSayisi = fitted.secenekSayisi === 4 ? 4 : 5;
  const ogrenciNoEklensin = fitted.ogrenciNoEklensin !== false && fitted.noHane !== 0;
  const noHane = fitted.noHane;
  const soruSutun = fitted.soruSutun;
  const isFullOptik = soruSayisi > 50;
  const customHMm =
    isLegacy || isFullOptik
      ? undefined
      : computeMiniOptikHeightMm(
          soruSayisi,
          soruSutun,
          fitted.balonCapMm,
          fitted.duseyBoslukMm,
          ogrenciNoEklensin
        );

  const base: OptikSablon = {
    sablonKodu: `${isFullOptik ? 'TAM' : 'MINI'}-${soruSayisi}S-${fitted.kitapcik || 'A'}`,
    ad: fitted.baslik || `${isFullOptik ? 'Tam Optik' : 'Mini Optik'} (${soruSayisi} Soru)`,
    preset: 'custom',
    kagitBoyutu: isFullOptik ? 'A4' : 'A4_YARIM',
    sayfaYonu: isFullOptik ? 'dikey' : 'yatay',
    secenekSayisi,
    baloncukBoyutu: fitted.balonCapMm <= 3.3 ? 'kucuk' : fitted.balonCapMm >= 4.4 ? 'buyuk' : 'orta',
    balonCapMm: fitted.balonCapMm,
    yatayBoslukMm: fitted.yatayBoslukMm,
    duseyBoslukMm: fitted.duseyBoslukMm,
    customHeightMm: customHMm,
    kisiyeOzelMi: false,
    alanlar: ogrenciNoEklensin
      ? [{ key: 'numara', label: 'Öğrenci No', enabled: true, uzunluk: noHane, tur: 'rakam' }]
      : [],
    bolumler: [{ ad: 'Cevaplar', soruSayisi }],
    bloklar: [],
  };

  const dims = getPaperDimensions(base.kagitBoyutu, base.sayfaYonu, customHMm);
  const { capMm, yatayMm } = getEffectiveBubbleParams(base);
  const stepXMm = capMm + yatayMm;

  if (isLegacy) {
    const noWidthMm = 3.0 + noHane * stepXMm;
    const bloklar: OptikBlok[] = [
      {
        id: 'mini_no',
        tip: 'alan',
        label: 'Öğrenci No',
        x: 0.03,
        y: 0.04,
        w: noWidthMm / dims.wMm,
        h: 0.4,
        fieldKey: 'numara',
        tur: 'rakam',
        uzunluk: noHane,
      },
      {
        id: 'mini_qr',
        tip: 'qr',
        label: 'QR',
        x: 0.03,
        y: 0.5,
        w: 0.17,
        h: 0.34,
      },
    ];
    const startX = Math.max(0.23, (0.03 * dims.wMm + noWidthMm + 5.0) / dims.wMm);
    const colWidthMm = 3.0 + 6.5 + secenekSayisi * stepXMm;
    const colGapMm = 3.0;
    const perCol = Math.ceil(soruSayisi / soruSutun);
    let qCursor = 1;
    for (let c = 0; c < soruSutun && qCursor <= soruSayisi; c++) {
      const countInCol = Math.min(perCol, soruSayisi - qCursor + 1);
      const colX = startX + (c * (colWidthMm + colGapMm)) / dims.wMm;
      bloklar.push({
        id: `mini_q_${c + 1}`,
        tip: 'soru',
        label: `Soru ${qCursor}-${qCursor + countInCol - 1}`,
        x: colX,
        y: 0.04,
        w: colWidthMm / dims.wMm,
        h: 0.5,
        soruSayisi: countInCol,
        baslangicNo: qCursor,
      });
      qCursor += countInCol;
    }
    base.bloklar = syncAutoBlockSizes(bloklar, base);
    return base;
  }

  const colPlan = computeMiniOptikQuestionColumns(
    soruSayisi,
    soruSutun,
    secenekSayisi,
    noHane,
    stepXMm,
    dims.wMm
  );

  const bloklar: OptikBlok[] = [
    ...(ogrenciNoEklensin
      ? [
          {
            id: 'mini_no',
            tip: 'alan' as const,
            label: 'Öğrenci No',
            x: colPlan.noX,
            y: 0.04,
            w: colPlan.noW,
            h: 0.4,
            fieldKey: 'numara' as const,
            tur: 'rakam' as const,
            uzunluk: noHane,
          },
        ]
      : []),
    {
      id: 'mini_qr',
      tip: 'qr' as const,
      label: 'QR',
      x: colPlan.qrX,
      y: 0.04,
      w: colPlan.qrW,
      h: isFullOptik ? 0.42 : 0.90,
    },
  ];

  for (const col of colPlan.columns) {
    bloklar.push({
      id: `mini_q_${col.colIndex + 1}`,
      tip: 'soru',
      label: `Soru ${col.qStart}-${col.qStart + col.count - 1}`,
      x: col.x,
      y: 0.04,
      w: col.w,
      h: 0.5,
      soruSayisi: col.count,
      baslangicNo: col.qStart,
    });
  }

  base.bloklar = syncAutoBlockSizes(bloklar, base);
  return base;
}

export interface RenderedMiniOptik {
  pngBase64: string; // data:image/png;base64,...
  qrText: string;
  sablon: OptikSablon;
  widthMm: number;
  heightMm: number;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    try {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), 2500);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export async function renderMiniOptikPng(
  params: MiniOptikParams
): Promise<RenderedMiniOptik | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return null;
  }

  const fitted = fitMiniOptikMetrics(params);
  const qrText = encodeMiniOptikQr(fitted);
  const sablon = buildMiniOptikSablon(fitted);
  const customHMm =
    fitted.soruSayisi > 50
      ? undefined
      : computeMiniOptikHeightMm(
          fitted.soruSayisi,
          fitted.soruSutun,
          fitted.balonCapMm,
          fitted.duseyBoslukMm,
          fitted.ogrenciNoEklensin !== false
        );
  const dims = getPaperDimensions(sablon.kagitBoyutu, sablon.sayfaYonu, customHMm);
  const { capMm, yatayMm, duseyMm } = getEffectiveBubbleParams(sablon);

  const W = 1400;
  const H = Math.round((W * dims.hMm) / dims.wMm); // ~987
  const fMargin = Math.round(W * 0.036); // ~50px (matches 36/1000)
  const spanX = W - 2 * fMargin;
  const spanY = H - 2 * fMargin;

  const pxPerMmX = spanX / dims.wMm;
  const pxPerMmY = spanY / dims.hMm;
  const stepXPx = (capMm + yatayMm) * pxPerMmX;
  const stepYPx = (capMm + duseyMm) * pxPerMmY;
  const rPx = (capMm / 2) * pxPerMmX;
  const headerBandPx = 5.0 * pxPerMmY;
  const writeBoxPx = 5.5 * pxPerMmY;
  const padXPx = 1.5 * pxPerMmX;
  const numColPx = 6.5 * pxPerMmX;

  const toX = (nx: number) => fMargin + nx * spanX;
  const toY = (ny: number) => fMargin + ny * spanY;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Beyaz arka plan + ince dış çerçeve
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  // 8 hizalama işareti: Sol-üst büyük kare (yön tespiti için), diğer 3 köşe ve 4 kenar ortası daire
  ctx.fillStyle = '#000000';
  const tlSize = Math.round(W * 0.036);
  const othRad = Math.round(W * 0.015);
  const midRad = Math.round(W * 0.013);
  ctx.fillRect(fMargin - tlSize / 2, fMargin - tlSize / 2, tlSize, tlSize);
  for (const [fx, fy, rad] of [
    [W - fMargin, fMargin, othRad],
    [fMargin, H - fMargin, othRad],
    [W - fMargin, H - fMargin, othRad],
    [W / 2, fMargin, midRad],
    [W / 2, H - fMargin, midRad],
    [fMargin, H / 2, midRad],
    [W - fMargin, H / 2, midRad],
  ] as [number, number, number][]) {
    ctx.beginPath();
    ctx.arc(fx, fy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const options = ['A', 'B', 'C', 'D', 'E'].slice(0, sablon.secenekSayisi);

  let noBlockBottomY = 0;
  let noBlockX = 0;
  let noBlockW = 0;

  for (const blk of sablon.bloklar || []) {
    const bx = toX(blk.x);
    const by = toY(blk.y);
    const bw = blk.w * spanX;
    const bh = blk.h * spanY;

    if (blk.tip === 'qr') {
      // Sağ taraf: Geniş QR + Mini Logo + Sınav Bilgisi + Öğrenci Okuma Adresi kartı
      drawRoundedRect(ctx, bx, by, bw, bh, 12);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      let curY = by + 14;
      const centerX = bx + bw / 2;

      // 1) Sınav başlığı & Kitapçık rozeti (Logoyu QR koda eklemiyoruz)
      if (params.baslik) {
        const cleanTitle = params.baslik.trim().slice(0, 32);
        ctx.fillStyle = '#0f172a';
        ctx.font = `bold ${Math.max(13, Math.round(bw * 0.052))}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(cleanTitle, centerX, curY, bw - 18);
        curY += Math.round(bw * 0.068) + 6;
      }

      const badgeH = 30;
      const badgeW = Math.min(bw - 20, 280);
      drawRoundedRect(ctx, centerX - badgeW / 2, curY, badgeW, badgeH, 8);
      ctx.fillStyle = '#1e3a8a';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.max(13, Math.round(bw * 0.048))}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `${params.kitapcik || 'A'} KİTAPÇIĞI  •  ${params.soruSayisi} SORU`,
        centerX,
        curY + badgeH / 2 + 0.5,
        badgeW - 12
      );
      curY += badgeH + 12;

      // 2) Kalan boşluğa göre otomatik büyüyen, rahat okunur QR Kod
      const footerReserve = params.herkesOkusun ? 124 : 78;
      const maxQrByHeight = Math.max(150, by + bh - curY - footerReserve);
      const boxSide = Math.min(bw - 20, maxQrByHeight, 480);
      const qr = QRCode.create(qrText, { errorCorrectionLevel: 'M' });
      const modules = qr.modules.size;
      const cell = boxSide / (modules + 4);
      const ox = centerX - boxSide / 2;
      const oy = curY;

      drawRoundedRect(ctx, ox - 4, oy - 4, boxSide + 8, boxSide + 8, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#000000';
      for (let r = 0; r < modules; r++) {
        for (let c = 0; c < modules; c++) {
          if (qr.modules.get(r, c)) {
            ctx.fillRect(
              ox + (c + 2) * cell,
              oy + (r + 2) * cell,
              Math.ceil(cell),
              Math.ceil(cell)
            );
          }
        }
      }
      curY = oy + boxSide + 14;

      // 4) Alt bilgi: Herkes Okusun açıksa öğrenciye okutma adresini net göster
      const infoBoxX = bx + 10;
      const infoBoxW = bw - 20;
      const infoBoxH = Math.max(58, by + bh - curY - 10);
      if (params.herkesOkusun) {
        const rawUrl = (params.okumaAdresi || 'ogretmenajanda.runasp.net/mgtest')
          .replace(/^https?:\/\//i, '');
        drawRoundedRect(ctx, infoBoxX, curY, infoBoxW, infoBoxH, 8);
        ctx.fillStyle = '#ecfdf5';
        ctx.fill();
        ctx.strokeStyle = '#6ee7b7';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.fillStyle = '#065f46';
        ctx.font = `bold ${Math.max(12, Math.round(bw * 0.044))}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('KENDİNİ KONTROL ET (QR OKUT)', centerX, curY + 8, infoBoxW - 10);

        ctx.fillStyle = '#047857';
        ctx.font = `bold ${Math.max(11, Math.round(bw * 0.041))}px Arial`;
        ctx.fillText(rawUrl, centerX, curY + 28, infoBoxW - 10);

        ctx.fillStyle = '#334155';
        ctx.font = `${Math.max(10, Math.round(bw * 0.036))}px Arial`;
        ctx.fillText('adresine girip "QR Okut" butonuna basın', centerX, curY + 48, infoBoxW - 10);
        if (infoBoxH >= 84) {
          ctx.fillText('(veya Öğretmen Ajanda > Öğrenci Ekranı)', centerX, curY + 66, infoBoxW - 10);
        }
      } else {
        drawRoundedRect(ctx, infoBoxX, curY, infoBoxW, Math.min(infoBoxH, 74), 8);
        ctx.fillStyle = '#eff6ff';
        ctx.fill();
        ctx.strokeStyle = '#bfdbfe';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = '#1e3a8a';
        ctx.font = `bold ${Math.max(11, Math.round(bw * 0.041))}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('ÖĞRETMEN OPTİK OKUMA ALANI', centerX, curY + 10, infoBoxW - 10);

        ctx.fillStyle = '#475569';
        ctx.font = `${Math.max(10, Math.round(bw * 0.036))}px Arial`;
        const lockNote = params.olusturanKullaniciAdi
          ? `Yetkili: @${params.olusturanKullaniciAdi}`
          : 'Yalnızca testi oluşturan öğretmen okutabilir';
        ctx.fillText(lockNote, centerX, curY + 32, infoBoxW - 10);
      }
      continue;
    }

    // Blok kutusu + başlık bandı
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(bx, by, bw, headerBandPx);
    ctx.fillStyle = '#0f172a';
    ctx.font = `bold ${Math.max(13, Math.round(headerBandPx * 0.52))}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(blk.label || '', bx + bw / 2, by + headerBandPx / 2);

    if (blk.tip === 'alan') {
      noBlockX = bx;
      noBlockW = bw;
      noBlockBottomY = by + bh;

      const cols = Math.max(1, blk.uzunluk || 5);
      // Manuel yazma kutucukları
      for (let c = 0; c < cols; c++) {
        const cx = bx + padXPx + (c + 0.5) * stepXPx;
        const boxW = stepXPx * 0.86;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(cx - boxW / 2, by + headerBandPx + 2, boxW, writeBoxPx - 3);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - boxW / 2, by + headerBandPx + 2, boxW, writeBoxPx - 3);
      }
      for (let r = 0; r < digits.length; r++) {
        const cy = by + headerBandPx + writeBoxPx + (r + 0.5) * stepYPx;
        for (let c = 0; c < cols; c++) {
          const cx = bx + padXPx + (c + 0.5) * stepXPx;
          ctx.beginPath();
          ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          ctx.fillStyle = '#94a3b8';
          ctx.font = `bold ${Math.max(10, Math.round(rPx * 1.15))}px Arial`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(digits[r], cx, cy + 0.5);
        }
      }
    } else if (blk.tip === 'soru') {
      const qCount = Math.max(1, blk.soruSayisi || 10);
      const qStart = blk.baslangicNo || 1;
      for (let r = 0; r < qCount; r++) {
        const cy = by + headerBandPx + (r + 0.5) * stepYPx;
        ctx.fillStyle = '#0f172a';
        ctx.font = `bold ${Math.max(11, Math.round(rPx * 1.15))}px Arial`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(qStart + r), bx + numColPx - 4, cy + 0.5);

        for (let o = 0; o < options.length; o++) {
          const cx = bx + numColPx + (o + 0.5) * stepXPx;
          ctx.beginPath();
          ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          ctx.fillStyle = '#94a3b8';
          ctx.font = `bold ${Math.max(10, Math.round(rPx * 1.15))}px Arial`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(options[o], cx, cy + 0.5);
        }
      }
    }
  }

  // Sol altta Öğrenci No bloğunun altında kalan boşluğa küçük Ad Soyad & İmza kutusu çiz (OMR alanlarıyla çakışmaz)
  const availBelowNo = H - fMargin - 16 - (noBlockBottomY + 14);
  if (noBlockW > 90 && availBelowNo >= 90) {
    const boxY = noBlockBottomY + 14;
    const boxH = Math.min(availBelowNo, 180);
    drawRoundedRect(ctx, noBlockX, boxY, noBlockW, boxH, 8);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('Ad Soyad:', noBlockX + 8, boxY + 10, noBlockW - 16);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(noBlockX + 8, boxY + 46);
    ctx.lineTo(noBlockX + noBlockW - 8, boxY + 46);
    ctx.stroke();

    if (boxH >= 120) {
      ctx.fillText('Sınıf / İmza:', noBlockX + 8, boxY + 58, noBlockW - 16);
      ctx.beginPath();
      ctx.moveTo(noBlockX + 8, boxY + 94);
      ctx.lineTo(noBlockX + noBlockW - 8, boxY + 94);
      ctx.stroke();
    }
  }

  return {
    pngBase64: canvas.toDataURL('image/png'),
    qrText,
    sablon,
    widthMm: dims.wMm,
    heightMm: dims.hMm,
  };
}
