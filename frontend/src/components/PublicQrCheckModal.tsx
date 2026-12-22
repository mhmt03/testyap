import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import jsQR from 'jsqr';
import * as jpeg from 'jpeg-js';
import { publicQrCheckImage, PublicQrCheckResponse } from '../services/optikService';
import { ImageCropperModal } from './ImageCropperModal';

interface Props {
  visible: boolean;
  initialMode?: 'evaluate' | 'keyOnly';
  onClose: () => void;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64ToUint8(base64: string): Uint8Array {
  const comma = base64.indexOf(',');
  const raw = (comma >= 0 ? base64.slice(comma + 1) : base64).replace(/[^A-Za-z0-9+/=]/g, '');
  if (!raw.length) return new Uint8Array(0);
  const pad = raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0;
  const outLen = Math.max(0, Math.floor((raw.length * 3) / 4) - pad);
  const out = new Uint8Array(outLen);
  let idx = 0;
  for (let i = 0; i < raw.length; i += 4) {
    const c0 = Math.max(0, B64_CHARS.indexOf(raw[i]));
    const c1 = Math.max(0, B64_CHARS.indexOf(raw[i + 1]));
    const c2 = Math.max(0, B64_CHARS.indexOf(raw[i + 2]));
    const c3 = Math.max(0, B64_CHARS.indexOf(raw[i + 3]));
    const t = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (idx < outLen) out[idx++] = (t >> 16) & 0xff;
    if (idx < outLen) out[idx++] = (t >> 8) & 0xff;
    if (idx < outLen) out[idx++] = t & 0xff;
  }
  return out;
}

function cropRgba(
  src: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  cw: number,
  ch: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const sy = Math.min(h - 1, Math.max(0, y0 + y));
    for (let x = 0; x < cw; x++) {
      const sx = Math.min(w - 1, Math.max(0, x0 + x));
      const si = (sy * w + sx) * 4;
      const di = (y * cw + x) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = 255;
    }
  }
  return out;
}

function runJsQrWithBoost(buf: Uint8ClampedArray, w: number, h: number): string | undefined {
  const fn: any =
    typeof jsQR === 'function'
      ? jsQR
      : typeof (jsQR as any)?.default === 'function'
      ? (jsQR as any).default
      : null;
  if (!fn || w < 8 || h < 8) return undefined;

  const hit1 = fn(buf, w, h, { inversionAttempts: 'attemptBoth' });
  if (hit1?.data) return String(hit1.data);

  let sum = 0;
  for (let i = 0; i < buf.length; i += 4) {
    sum += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
  }
  const thr = (sum / Math.max(1, w * h)) * 0.88;
  const bin = new Uint8ClampedArray(buf.length);
  for (let i = 0; i < buf.length; i += 4) {
    const lum = 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2];
    const v = lum < thr ? 0 : 255;
    bin[i] = v;
    bin[i + 1] = v;
    bin[i + 2] = v;
    bin[i + 3] = 255;
  }
  const hit2 = fn(bin, w, h, { inversionAttempts: 'attemptBoth' });
  return hit2?.data ? String(hit2.data) : undefined;
}

async function decodeMgtQrCrossPlatform(dataUrl: string): Promise<string | undefined> {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const src = dataUrl.startsWith('data:') ? dataUrl : `data:image/jpeg;base64,${dataUrl}`;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = document.createElement('img');
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = src;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return undefined;

    if (typeof (window as any).BarcodeDetector === 'function') {
      try {
        const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
        const list = await detector.detect(img);
        const found = list?.find((d: any) => String(d?.rawValue || '').startsWith('MGTQ1:'));
        if (found?.rawValue) return String(found.rawValue);
      } catch {}
    }

    const scanRect = (sx: number, sy: number, sw: number, sh: number, scaleUp = 1.8) => {
      const scale = Math.min(scaleUp, 1500 / Math.max(1, Math.max(sw, sh)));
      const pad = 20;
      const cw = Math.max(1, Math.round(sw * scale)) + pad * 2;
      const ch = Math.max(1, Math.round(sh * scale)) + pad * 2;
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) return undefined;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, sx, sy, sw, sh, pad, pad, cw - pad * 2, ch - pad * 2);
      const id = ctx.getImageData(0, 0, cw, ch);
      return runJsQrWithBoost(id.data, cw, ch);
    };

    // Yeni düzende büyük QR kod sağ yarıda (x:0.50..1.0); dikey/yan çekimde üst veya alt yarıda olabilir
    const regions: [number, number, number, number, number][] = [
      [Math.floor(w * 0.48), 0, Math.ceil(w * 0.52), h, 2.0],
      [0, 0, w, Math.ceil(h * 0.55), 2.0],
      [0, Math.floor(h * 0.45), w, Math.ceil(h * 0.55), 2.0],
      [0, 0, Math.ceil(w * 0.52), h, 2.0],
      [0, Math.floor(h * 0.38), Math.ceil(w * 0.46), Math.ceil(h * 0.62), 2.2],
      [0, 0, w, h, 1.4],
    ];
    for (const [sx, sy, sw, sh, sc] of regions) {
      const hit = scanRect(sx, sy, sw, sh, sc);
      if (hit && hit.startsWith('MGTQ1:')) return hit;
    }
    return undefined;
  }

  // Mobil (Android / iOS APK): jpeg-js + jsQR
  const bytes = base64ToUint8(dataUrl);
  const decoded = jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 24 });
  if (!decoded?.data || !decoded.width || !decoded.height) return undefined;
  const { width: w, height: h, data } = decoded;

  // 1) Sağ yarı (yeni büyük QR)
  const rx = Math.floor(w * 0.48);
  const rw = w - rx;
  const hitRight = runJsQrWithBoost(cropRgba(data, w, h, rx, 0, rw, h), rw, h);
  if (hitRight?.startsWith('MGTQ1:')) return hitRight;

  // 2) Sol yarı (180° ters veya eski sol-alt QR)
  const lw = Math.floor(w * 0.52);
  const hitLeft = runJsQrWithBoost(cropRgba(data, w, h, 0, 0, lw, h), lw, h);
  if (hitLeft?.startsWith('MGTQ1:')) return hitLeft;

  // 3) Tam görsel (sadece QR yakından çekildiyse)
  const full = new Uint8ClampedArray(data);
  const hitFull = runJsQrWithBoost(full, w, h);
  return hitFull?.startsWith('MGTQ1:') ? hitFull : undefined;
}

export function PublicQrCheckModal({ visible, initialMode = 'evaluate', onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [scanMode, setScanMode] = useState<'evaluate' | 'keyOnly'>(initialMode);
  const [okumaDerinligi, setOkumaDerinligi] = useState<1 | 2 | 3>(2);
  const [liveAutoScan, setLiveAutoScan] = useState(false);
  const [liveFocusingMsg, setLiveFocusingMsg] = useState<string | null>(null);
  const [cropUri, setCropUri] = useState<string | null>(null);
  const [lastRawImage, setLastRawImage] = useState<string | null>(null);
  const [result, setResult] = useState<PublicQrCheckResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [showAnswerKeyBox, setShowAnswerKeyBox] = useState(true);

  const [webCamActive, setWebCamActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const videoRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const liveBusyRef = useRef(false);

  const stopWebCam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setWebCamActive(false);
  };

  useEffect(() => {
    if (visible) {
      setScanMode(initialMode);
    }
    if (!visible) {
      stopWebCam();
    }
    return () => stopWebCam();
  }, [visible]);

  useEffect(() => {
    if (!webCamActive || Platform.OS !== 'web') return;
    let cancelled = false;
    (async () => {
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
            advanced: [{ focusMode: 'continuous' } as any],
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (e: any) {
        stopWebCam();
        Alert.alert(
          'Kamera Açılamadı',
          e?.message || 'Kamera izni verilemedi. "Görsel Seç" butonuyla fotoğraf seçebilirsiniz.'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [webCamActive, facingMode]);

  const analyzeDataUrl = async (dataUrl: string, forceKeyOnly?: boolean, depthOverride?: 1 | 2 | 3) => {
    const isKeyOnly = forceKeyOnly ?? scanMode === 'keyOnly';
    const depth = depthOverride ?? okumaDerinligi;
    setLastRawImage(dataUrl);
    setLoading(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const qrText = await decodeMgtQrCrossPlatform(dataUrl);
      if (!qrText) {
        throw new Error(
          isKeyOnly
            ? 'Görsel üzerinde geçerli bir sınav QR kodu (MGTQ1) okunamadı. Lütfen QR kodu net çekin veya "Kırp" ile yakınlaştırın.'
            : 'Görsel üzerinde anahtar gömülü test QR kodu okunamadı. Lütfen mini optik bölümünün 4 siyah köşe karesi ve QR kodu net çıkacak şekilde çekin veya kırpın.'
        );
      }
      const res = await publicQrCheckImage(isKeyOnly ? '' : dataUrl, qrText, isKeyOnly, depth);
      setResult(res);
      setShowAnswerKeyBox(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Form okunamadı.');
    } finally {
      setLoading(false);
    }
  };

  // Canlı Kamerada Anlık Otomatik Okuma Döngüsü (QR görülünce odaklama için 1.2 sn bekler)
  useEffect(() => {
    if (!webCamActive || !liveAutoScan || Platform.OS !== 'web') {
      setLiveFocusingMsg(null);
      return;
    }
    let active = true;
    const timer = setInterval(async () => {
      if (!active || liveBusyRef.current || loading) return;
      const video = videoRef.current as HTMLVideoElement | null;
      if (!video || !video.videoWidth || !video.videoHeight) return;
      liveBusyRef.current = true;
      try {
        const snapFrame = () => {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', 0.92);
        };
        const firstUrl = snapFrame();
        if (!firstUrl) return;
        const qrText = await decodeMgtQrCrossPlatform(firstUrl);
        if (qrText && active) {
          setLiveFocusingMsg('QR algılandı, kameranın netlemesi için sabit tutun...');
          await new Promise((r) => setTimeout(r, 1200));
          if (!active) return;
          const sharpUrl = snapFrame() || firstUrl;
          setLiveFocusingMsg(null);
          stopWebCam();
          await analyzeDataUrl(sharpUrl);
        }
      } catch {
      } finally {
        liveBusyRef.current = false;
      }
    }, 900);
    return () => {
      active = false;
      setLiveFocusingMsg(null);
      clearInterval(timer);
    };
  }, [webCamActive, liveAutoScan, loading, okumaDerinligi, scanMode]);

  const handleDownloadKeyTxt = async (res: PublicQrCheckResponse) => {
    const lines = [
      `SINAV CEVAP ANAHTARI (${res.kitapcik} KİTAPÇIĞI - ${res.soruSayisi} SORU)`,
      '--------------------------------------------------',
      ...res.sorular.map((q) => `${q.soruNo}. ${q.dogruCevap || '-'}`),
    ];
    const content = lines.join('\r\n');
    const fileName = `cevap_anahtari_${res.kitapcik}_${res.soruSayisi}soru.txt`;

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const uri = `${FileSystem.cacheDirectory || ''}${fileName}`;
    await FileSystem.writeAsStringAsync(uri, content, { encoding: 'utf8' });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: 'Cevap Anahtarını İndir / Paylaş' });
    }
  };

  const handleSnapWebCam = async (withCrop = false) => {
    const video = videoRef.current as HTMLVideoElement | null;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopWebCam();
    if (withCrop) {
      setCropUri(dataUrl);
      return;
    }
    await analyzeDataUrl(dataUrl);
  };

  const handleCameraPress = async () => {
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function') {
        setWebCamActive(true);
        return;
      }
      await handlePickGallery();
      return;
    }

    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (perm.status !== 'granted') {
      Alert.alert('Kamera İzni', 'Formu okutmak için kamera izni gereklidir.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.92,
      base64: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    const b64 =
      asset.base64 || (await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' }));
    await analyzeDataUrl(`data:image/jpeg;base64,${b64}`);
  };

  const handlePickGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.9,
      base64: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    if (asset.base64) {
      await analyzeDataUrl(`data:image/jpeg;base64,${asset.base64}`);
    } else if (Platform.OS === 'web') {
      const r = await fetch(asset.uri);
      const blob = await r.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      await analyzeDataUrl(dataUrl);
    } else {
      const b64 = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'base64' });
      await analyzeDataUrl(`data:image/jpeg;base64,${b64}`);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <View style={styles.iconBadge}>
                <Ionicons name="qr-code-outline" size={20} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Hızlı QR Test Okut & Cevap Anahtarı</Text>
                <Text style={styles.subtitle}>
                  Öğretmenin öğrenci okumasına açtığı testleri kontrol edin veya cevap anahtarını alın
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => {
                stopWebCam();
                onClose();
              }}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={22} color="#334155" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            {/* Mod Seçimi: Formumu Okut vs Sadece Sınavın Cevap Anahtarını Al */}
            <View style={styles.modeSwitchRow}>
              <TouchableOpacity
                style={[styles.modePill, scanMode === 'evaluate' && styles.modePillActive]}
                onPress={() => setScanMode('evaluate')}
              >
                <Ionicons
                  name="checkmark-done-circle-outline"
                  size={17}
                  color={scanMode === 'evaluate' ? '#fff' : '#334155'}
                />
                <Text style={[styles.modePillText, scanMode === 'evaluate' && styles.modePillTextActive]}>
                  Formumu Okut (D/Y + Anahtar)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modePill, scanMode === 'keyOnly' && styles.modePillKeyActive]}
                onPress={() => setScanMode('keyOnly')}
              >
                <Ionicons
                  name="key-outline"
                  size={17}
                  color={scanMode === 'keyOnly' ? '#fff' : '#334155'}
                />
                <Text style={[styles.modePillText, scanMode === 'keyOnly' && styles.modePillTextActive]}>
                  Sadece Cevap Anahtarını Al
                </Text>
              </TouchableOpacity>
            </View>

            {/* Okuma Derinliği (Hassasiyet) Seçici */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: '#334155' }}>Okuma Derinliği:</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {([
                  { d: 1, lbl: 'Normal' },
                  { d: 2, lbl: 'Hassas' },
                  { d: 3, lbl: 'Çok Derin' },
                ] as const).map((opt) => (
                  <TouchableOpacity
                    key={opt.d}
                    onPress={() => {
                      setOkumaDerinligi(opt.d);
                      if (lastRawImage) analyzeDataUrl(lastRawImage, undefined, opt.d);
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: okumaDerinligi === opt.d ? '#1e3a8a' : '#cbd5e1',
                      backgroundColor: okumaDerinligi === opt.d ? '#1e3a8a' : '#f8fafc',
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: okumaDerinligi === opt.d ? '#fff' : '#334155' }}>
                      {opt.lbl}
                    </Text>
                  </TouchableOpacity>
                ))}
                {lastRawImage && (
                  <TouchableOpacity
                    onPress={() => setCropUri(lastRawImage)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: '#fef3c7',
                      borderWidth: 1,
                      borderColor: '#f59e0b',
                    }}
                  >
                    <Ionicons name="crop" size={13} color="#b45309" />
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#b45309' }}>Kırp & Yeniden Okut</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            <View style={styles.tipBox}>
              <Ionicons name="information-circle-outline" size={18} color="#1e40af" />
              <Text style={styles.tipText}>
                {scanMode === 'keyOnly' ? (
                  <>
                    Yalnızca kağıdın sağındaki <Text style={{ fontWeight: '800' }}>büyük QR kodu</Text> çekmeniz yeterlidir; sınavın doğru cevap anahtarı hemen listelenir.
                  </>
                ) : (
                  <>
                    Test kağıdının altındaki mini optik alanının <Text style={{ fontWeight: '800' }}>4 siyah köşe karesi</Text> ve sağdaki <Text style={{ fontWeight: '800' }}>QR kodu</Text> kadraja tam girecek şekilde düz çekin.
                  </>
                )}
              </Text>
            </View>

            {webCamActive && Platform.OS === 'web' ? (
              <View style={styles.camContainer}>
                <View style={styles.videoWrap}>
                  {React.createElement('video', {
                    ref: videoRef,
                    playsInline: true,
                    muted: true,
                    autoPlay: true,
                    style: {
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      backgroundColor: '#0f172a',
                    },
                  })}
                  <View pointerEvents="none" style={styles.guideRect}>
                    <View style={[styles.corner, { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 }]} />
                    <View style={[styles.corner, { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 }]} />
                    <View style={[styles.corner, { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 }]} />
                    <View style={[styles.corner, { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 }]} />
                  </View>
                  {liveFocusingMsg && (
                    <View style={{ position: 'absolute', bottom: 12, left: 16, right: 16, backgroundColor: 'rgba(22,163,74,0.9)', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, alignItems: 'center' }}>
                      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>{liveFocusingMsg}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.camActions}>
                  <TouchableOpacity
                    style={[
                      styles.camSecondaryBtn,
                      liveAutoScan && { backgroundColor: '#dcfce7', borderColor: '#4ade80' },
                    ]}
                    onPress={() => setLiveAutoScan((v) => !v)}
                  >
                    <Ionicons name="flash" size={16} color={liveAutoScan ? '#15803d' : '#64748b'} />
                    <Text style={[styles.camSecondaryTxt, liveAutoScan && { color: '#15803d' }]}>
                      {liveAutoScan ? 'Anlık: Açık' : 'Anlık: Kapalı'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.camSecondaryBtn}
                    onPress={() =>
                      setFacingMode((p) => (p === 'environment' ? 'user' : 'environment'))
                    }
                  >
                    <Ionicons name="camera-reverse-outline" size={18} color="#1e3a8a" />
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.camSnapBtn} onPress={() => handleSnapWebCam(false)}>
                    <Ionicons name="camera" size={19} color="#fff" />
                    <Text style={styles.camSnapTxt}>
                      {scanMode === 'keyOnly' ? 'QR Çek' : 'Çek & Okut'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.camSecondaryBtn, { backgroundColor: '#fef3c7', borderColor: '#f59e0b' }]}
                    onPress={() => handleSnapWebCam(true)}
                  >
                    <Ionicons name="crop" size={16} color="#b45309" />
                    <Text style={[styles.camSecondaryTxt, { color: '#b45309' }]}>Çek & Kırp</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.camCancelBtn} onPress={stopWebCam}>
                    <Text style={{ color: '#475569', fontWeight: '700', fontSize: 13 }}>İptal</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[
                    styles.camBtn,
                    scanMode === 'keyOnly' && { backgroundColor: '#7c3aed' },
                    loading && { opacity: 0.6 },
                  ]}
                  disabled={loading}
                  onPress={handleCameraPress}
                >
                  <Ionicons name={scanMode === 'keyOnly' ? 'key' : 'camera'} size={21} color="#fff" />
                  <Text style={styles.camBtnText}>
                    {scanMode === 'keyOnly' ? 'Kameradan QR Okut' : 'Kameradan Çek'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.galBtn, loading && { opacity: 0.6 }]}
                  disabled={loading}
                  onPress={handlePickGallery}
                >
                  <Ionicons name="images-outline" size={20} color="#1e3a8a" />
                  <Text style={styles.galBtnText}>Görsel Seç</Text>
                </TouchableOpacity>
              </View>
            )}

            {loading && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="small" color="#2563eb" />
                <Text style={styles.loadingText}>
                  {scanMode === 'keyOnly'
                    ? 'QR koddan sınav cevap anahtarı çıkarılıyor...'
                    : 'QR okunuyor ve cevaplarınız kontrol ediliyor...'}
                </Text>
              </View>
            )}

            {errorMsg && (
              <View style={styles.errorCard}>
                <Ionicons name="lock-closed" size={20} color="#dc2626" />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            )}

            {result && (
              <View style={styles.resultBox}>
                <View style={styles.resultMetaRow}>
                  <Text style={styles.resultMetaText}>
                    Kitapçık: <Text style={{ fontWeight: '800' }}>{result.kitapcik}</Text> • Toplam{' '}
                    <Text style={{ fontWeight: '800' }}>{result.soruSayisi}</Text> Soru
                    {result.ogrenciNo ? ` • No: ${result.ogrenciNo}` : ''}
                  </Text>
                  <TouchableOpacity
                    style={styles.keyDlBtn}
                    onPress={() => handleDownloadKeyTxt(result)}
                  >
                    <Ionicons name="download-outline" size={15} color="#6d28d9" />
                    <Text style={styles.keyDlText}>Anahtarı İndir (.txt)</Text>
                  </TouchableOpacity>
                </View>

                {!result.keyOnly && (
                  <>
                    <View style={styles.scoreRow}>
                      <View style={[styles.scoreCard, { backgroundColor: '#dcfce7', borderColor: '#86efac' }]}>
                        <Text style={[styles.scoreNum, { color: '#15803d' }]}>{result.dogruSayisi}</Text>
                        <Text style={[styles.scoreLbl, { color: '#166534' }]}>DOĞRU</Text>
                      </View>
                      <View style={[styles.scoreCard, { backgroundColor: '#fee2e2', borderColor: '#fca5a5' }]}>
                        <Text style={[styles.scoreNum, { color: '#b91c1c' }]}>{result.yanlisSayisi}</Text>
                        <Text style={[styles.scoreLbl, { color: '#991b1b' }]}>YANLIŞ</Text>
                      </View>
                      <View style={[styles.scoreCard, { backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' }]}>
                        <Text style={[styles.scoreNum, { color: '#334155' }]}>{result.bosSayisi}</Text>
                        <Text style={[styles.scoreLbl, { color: '#475569' }]}>BOŞ</Text>
                      </View>
                    </View>

                    {result.uyarilar?.map((u, idx) => (
                      <View key={idx} style={styles.warnBox}>
                        <Ionicons name="warning-outline" size={15} color="#b45309" />
                        <Text style={styles.warnText}>{u}</Text>
                      </View>
                    ))}

                    <Text style={styles.sectionTitle}>Soru Bazlı Sonuçlar ve Doğru Cevaplar</Text>
                    <View style={styles.qGrid}>
                      {result.sorular.map((q) => {
                        const isCorrect = q.durum === 'dogru';
                        const isWrong = q.durum === 'yanlis';
                        const bg = isCorrect ? '#dcfce7' : isWrong ? '#fee2e2' : '#f1f5f9';
                        const border = isCorrect ? '#4ade80' : isWrong ? '#f87171' : '#cbd5e1';
                        const color = isCorrect ? '#15803d' : isWrong ? '#b91c1c' : '#475569';
                        const ogrAns = q.ogrenciCevap === '*' ? 'Çift' : q.ogrenciCevap || '—';
                        const keyAns = q.dogruCevap || '?';
                        const detail = isCorrect
                          ? `✓ ${ogrAns}`
                          : isWrong
                          ? `✗ ${ogrAns} → ${keyAns}`
                          : `Boş (${keyAns})`;

                        return (
                          <View
                            key={q.soruNo}
                            style={[styles.qBadge, { backgroundColor: bg, borderColor: border }]}
                          >
                            <Text style={styles.qNoText}>{q.soruNo}.</Text>
                            <Text style={[styles.qStatusText, { color }]}>{detail}</Text>
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}

                {/* Sınavın Tam Cevap Anahtarı Kartı */}
                <View style={styles.keyPanel}>
                  <TouchableOpacity
                    style={styles.keyPanelHeader}
                    onPress={() => setShowAnswerKeyBox((p) => !p)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="key-outline" size={16} color="#6d28d9" />
                      <Text style={styles.keyPanelTitle}>
                        Sınavın Doğru Cevap Anahtarı ({result.kitapcik} Kitapçığı)
                      </Text>
                    </View>
                    <Ionicons
                      name={showAnswerKeyBox ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#6d28d9"
                    />
                  </TouchableOpacity>
                  {showAnswerKeyBox && (
                    <View style={styles.keyChipsWrap}>
                      {result.sorular.map((q) => (
                        <View key={q.soruNo} style={styles.keyChip}>
                          <Text style={styles.keyChipNo}>{q.soruNo}.</Text>
                          <Text style={styles.keyChipVal}>{q.dogruCevap || '-'}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {result.onizlemeDataUrl && (
                  <View style={{ marginTop: 4 }}>
                    <TouchableOpacity
                      style={styles.previewToggle}
                      onPress={() => setShowPreview((p) => !p)}
                    >
                      <Ionicons
                        name={showPreview ? 'eye-off-outline' : 'eye-outline'}
                        size={16}
                        color="#1e40af"
                      />
                      <Text style={styles.previewToggleText}>
                        {showPreview ? 'Form Önizlemesini Gizle' : 'Algılanan Baloncuk Önizlemesini Gör'}
                      </Text>
                    </TouchableOpacity>
                    {showPreview && (
                      <Image
                        source={{ uri: result.onizlemeDataUrl }}
                        style={styles.previewImg}
                        resizeMode="contain"
                      />
                    )}
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>

      <ImageCropperModal
        visible={!!cropUri}
        imageUri={cropUri}
        onClose={() => setCropUri(null)}
        onCropped={(cropped) => {
          setCropUri(null);
          analyzeDataUrl(cropped);
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  sheet: {
    width: '100%',
    maxWidth: 650,
    maxHeight: '93%',
    backgroundColor: '#fff',
    borderRadius: 18,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15.5, fontWeight: '800', color: '#0f172a' },
  subtitle: { fontSize: 11.5, color: '#64748b', marginTop: 1 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { padding: 16, gap: 11 },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  modePill: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  modePillActive: {
    backgroundColor: '#059669',
    borderColor: '#059669',
  },
  modePillKeyActive: {
    backgroundColor: '#7c3aed',
    borderColor: '#7c3aed',
  },
  modePillText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#334155',
  },
  modePillTextActive: {
    color: '#fff',
  },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 10,
  },
  tipText: { flex: 1, fontSize: 12, color: '#1e3a8a', lineHeight: 17 },
  btnRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  camBtn: {
    flex: 1.2,
    minWidth: 170,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#059669',
    paddingVertical: 13,
    borderRadius: 11,
  },
  camBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '800' },
  galBtn: {
    flex: 1,
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    paddingVertical: 13,
    borderRadius: 11,
  },
  galBtnText: { color: '#1e3a8a', fontSize: 13.5, fontWeight: '800' },
  camContainer: { gap: 10 },
  videoWrap: {
    width: '100%',
    height: 340,
    backgroundColor: '#0f172a',
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  guideRect: {
    position: 'absolute',
    top: '10%',
    bottom: '10%',
    left: '8%',
    right: '8%',
  },
  corner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: '#22c55e',
  },
  camActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  camSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 9,
  },
  camSecondaryTxt: { color: '#1e3a8a', fontWeight: '700', fontSize: 12 },
  camSnapBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#16a34a',
    paddingVertical: 11,
    borderRadius: 9,
  },
  camSnapTxt: { color: '#fff', fontWeight: '800', fontSize: 13.5 },
  camCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    backgroundColor: '#f1f5f9',
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#eff6ff',
    padding: 12,
    borderRadius: 10,
  },
  loadingText: { fontSize: 13, fontWeight: '700', color: '#1e40af' },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    padding: 12,
    borderRadius: 10,
  },
  errorText: { flex: 1, fontSize: 12.5, color: '#b91c1c', fontWeight: '600', lineHeight: 18 },
  resultBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  resultMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  resultMetaText: { fontSize: 12.5, color: '#334155' },
  keyDlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f5f3ff',
    borderWidth: 1,
    borderColor: '#ddd6fe',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  keyDlText: { fontSize: 11.5, fontWeight: '800', color: '#6d28d9' },
  scoreRow: { flexDirection: 'row', gap: 8 },
  scoreCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1.5,
  },
  scoreNum: { fontSize: 24, fontWeight: '900' },
  scoreLbl: { fontSize: 11, fontWeight: '800', marginTop: 1 },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    padding: 8,
    borderRadius: 8,
  },
  warnText: { flex: 1, fontSize: 11.5, color: '#92400e' },
  sectionTitle: { fontSize: 13.5, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  qGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  qBadge: {
    width: '31%',
    minWidth: 102,
    flexGrow: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 9,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  qNoText: { fontSize: 11.5, fontWeight: '800', color: '#334155' },
  qStatusText: { fontSize: 11.5, fontWeight: '900' },
  keyPanel: {
    backgroundColor: '#faf5ff',
    borderWidth: 1,
    borderColor: '#ddd6fe',
    borderRadius: 11,
    padding: 10,
    gap: 8,
  },
  keyPanelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  keyPanelTitle: { fontSize: 12.5, fontWeight: '800', color: '#5b21b6' },
  keyChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  keyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#c4b5fd',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  keyChipNo: { fontSize: 11, color: '#64748b', fontWeight: '700' },
  keyChipVal: { fontSize: 12, color: '#4c1d95', fontWeight: '900' },
  previewToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    backgroundColor: '#eff6ff',
    borderRadius: 8,
  },
  previewToggleText: { fontSize: 12, fontWeight: '700', color: '#1e40af' },
  previewImg: {
    width: '100%',
    height: 260,
    marginTop: 8,
    borderRadius: 10,
    backgroundColor: '#0f172a',
  },
});
