import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { OptikDesignerCanvas } from '../components/OptikDesignerCanvas';
import { ImageCropperModal } from '../components/ImageCropperModal';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from 'xlsx';
import jsQR from 'jsqr';
import {
  deleteOptikTemplate,
  getOptikTemplates,
  pushBridgeResults,
  pushBridgeTemplate,
  saveOptikTemplate,
  scanOptikImages,
} from '../services/optikService';
import { getSavedTests, parseTestFromMgFile, SavedTestItem } from '../services/apiService';
import { buildMiniOptikSablon, decodeMiniOptikQr, DecodedMiniOptikQr } from '../services/miniOptikService';
import { confirmAction } from '../utils/confirm';
import { BridgeExamSession, KullaniciProfili } from '../types/models';
import {
  BaloncukBoyutu,
  KagitBoyutu,
  OptikOgrenci,
  OptikPreset,
  OptikSablon,
  OptikScanResponse,
  OptikScanResult,
  SayfaYonu,
  buildCompactQrPayload,
  buildPrintableOptikHtml,
  createPresetSablon,
  getEffectiveBubbleParams,
  syncAutoBlockSizes,
} from '../types/optik';

interface Props {
  user: KullaniciProfili;
  bridgeSession?: BridgeExamSession | null;
}

type OptikSubMode = 'design' | 'generate' | 'scan';

export function OptikScreen({ user, bridgeSession }: Props) {
  const [subMode, setSubMode] = useState<OptikSubMode>('design');
  const [templates, setTemplates] = useState<OptikSablon[]>([]);
  const [quizSoruSayisi, setQuizSoruSayisi] = useState<number>(20);
  const [quizSoruInput, setQuizSoruInput] = useState<string>('20');
  const [sablon, setSablon] = useState<OptikSablon>(() => createPresetSablon('quiz', 20));
  const [savingTpl, setSavingTpl] = useState(false);
  const [pushingBridge, setPushingBridge] = useState(false);
  const [hasDesignError, setHasDesignError] = useState(false);
  const [students, setStudents] = useState<OptikOgrenci[]>([]);
  const [filterGrade, setFilterGrade] = useState<string>('ALL');
  const [filterClass, setFilterClass] = useState<string>('ALL');
  const [excludedStudentKeys, setExcludedStudentKeys] = useState<Record<string, boolean>>({});
  const [studentFilterSearch, setStudentFilterSearch] = useState('');

  const [queuedImages, setQueuedImages] = useState<{ fileName: string; base64Data: string }[]>([]);
  const [scanning, setScanning] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [scanResponse, setScanResponse] = useState<OptikScanResponse | null>(null);
  const [txtFormat, setTxtFormat] = useState<'fixed' | 'delimited'>('delimited');
  const [separator, setSeparator] = useState<';' | '|'>(';');
  const [previewResult, setPreviewResult] = useState<OptikScanResult | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [editingResultIdx, setEditingResultIdx] = useState<number | null>(null);
  const [editNumara, setEditNumara] = useState('');
  const [editAd, setEditAd] = useState('');
  const [editSoyad, setEditSoyad] = useState('');
  const [editSinif, setEditSinif] = useState('');
  const [editKitapcik, setEditKitapcik] = useState('');
  const [editCevaplar, setEditCevaplar] = useState('');
  const [savedTests, setSavedTests] = useState<SavedTestItem[]>([]);
  const [selectedSavedTestId, setSelectedSavedTestId] = useState<number | null>(null);
  const [mgKeyPassword, setMgKeyPassword] = useState('');
  const [mgKeyLoading, setMgKeyLoading] = useState(false);
  const [manualKeyOpen, setManualKeyOpen] = useState(false);
  const [manualGrupCount, setManualGrupCount] = useState<1 | 2 | 3 | 4>(1);
  const [manualKeys, setManualKeys] = useState<{ A: string; B: string; C: string; D: string }>({
    A: '',
    B: '',
    C: '',
    D: '',
  });
  const [cumulativeMode, setCumulativeMode] = useState<boolean>(true);
  const [readStudentFromQr, setReadStudentFromQr] = useState<boolean>(true);
  const [readKeyFromQr, setReadKeyFromQr] = useState<boolean>(true);
  const [lookupStudentNameByNumber, setLookupStudentNameByNumber] = useState<boolean>(true);
  const [okumaDerinligi, setOkumaDerinligi] = useState<1 | 2 | 3>(2);
  const [cropQueueIdx, setCropQueueIdx] = useState<number | null>(null);
  const [lastScannedImages, setLastScannedImages] = useState<{ fileName: string; base64Data: string }[]>([]);
  const [cropLastIdx, setCropLastIdx] = useState<number | null>(null);
  const [testDropdownOpen, setTestDropdownOpen] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    title: string;
    detail: string;
    nextStep: string;
  } | null>(null);

  const loadTemplates = useCallback(async () => {
    const list = await getOptikTemplates(user);
    setTemplates(list);
  }, [user]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (subMode === 'scan') {
      getSavedTests(user?.id || 0).then(setSavedTests).catch(() => {});
    }
  }, [subMode, user]);

  useEffect(() => {
    if (!bridgeSession) return;
    if (bridgeSession.students?.length) {
      setStudents(bridgeSession.students);
    }
    if (bridgeSession.mode === 'optik-scan') {
      setSubMode('scan');
    } else if (bridgeSession.mode === 'optik-design') {
      setSubMode('design');
    }

    if (bridgeSession.sablonJson) {
      try {
        const parsed = JSON.parse(bridgeSession.sablonJson) as OptikSablon;
        setSablon(parsed);
        setSaveFeedback({
          title: `Mevcut Bağlı Form Yüklendi: ${parsed.ad}`,
          detail: `Şablon Kodu: ${parsed.sablonKodu} • Bu sınava daha önce bağladığınız tasarım yüklendi.`,
          nextStep: 'Dilerseniz düzenleyip tekrar kaydedin veya doğrudan "Form Oluştur" sekmesinden yazdırın.',
        });
        return;
      } catch {}
    }

    if (bridgeSession.dersler && bridgeSession.dersler.length > 0) {
      const base = createPresetSablon('custom');
      const headerBlocks = (base.bloklar || []).filter((b) => b.tip !== 'soru');

      // Dersleri dersGrubu'na göre grupla (aynı gruptaki dersler art arta, kesintisiz soru numarasıyla)
      const groupedMap = new Map<string, { ad: string; soruSayisi: number }>();
      for (const d of bridgeSession.dersler) {
        const groupName = (d.dersGrubu && d.dersGrubu.trim()) || d.ad;
        const qCount = Math.max(1, d.soruSayisi || 20);
        const existingGroup = groupedMap.get(groupName);
        if (existingGroup) {
          existingGroup.soruSayisi += qCount;
        } else {
          groupedMap.set(groupName, { ad: groupName, soruSayisi: qCount });
        }
      }
      const groupedLessons = Array.from(groupedMap.values());

      const qBlocks = groupedLessons.map((d, idx) => ({
        id: `blk_br_q_${idx + 1}`,
        tip: 'soru' as const,
        x: 0.03 + (idx % 4) * 0.24,
        y: 0.45 + Math.floor(idx / 4) * 0.28,
        w: 0.22,
        h: 0.3,
        label: d.ad,
        soruSayisi: d.soruSayisi,
        baslangicNo: 1,
        secenekSayisi: base.secenekSayisi,
      }));
      const next: OptikSablon = {
        ...base,
        ad: bridgeSession.sinavAdi || base.ad,
        okulAdi: bridgeSession.okulAdi || '',
        kisiyeOzelMi: !!bridgeSession.kisiyeOzelMi,
        bolumler: groupedLessons,
        bloklar: [...headerBlocks, ...qBlocks],
      };
      next.bloklar = syncAutoBlockSizes(next.bloklar || [], next);
      setSablon(next);
    } else if (bridgeSession.okulAdi) {
      setSablon((s) => ({
        ...s,
        okulAdi: s.okulAdi || bridgeSession.okulAdi || '',
        kisiyeOzelMi: bridgeSession.kisiyeOzelMi !== undefined ? !!bridgeSession.kisiyeOzelMi : s.kisiyeOzelMi,
      }));
    }
  }, [bridgeSession]);

  const handleLinkTemplateToBridge = async () => {
    if (!bridgeSession) return;
    setPushingBridge(true);
    try {
      const saved = await saveOptikTemplate(sablon, user);
      setSablon(saved);
      const sablonJson = JSON.stringify(saved);
      const inIframe = Platform.OS === 'web' && typeof window !== 'undefined' && window.parent !== window;
      if (inIframe) {
        window.parent.postMessage(
          {
            type: 'MGTEST_TEMPLATE_LINKED',
            sinavId: bridgeSession.sinavId,
            sablonKodu: saved.sablonKodu,
            sablonJson,
          },
          '*'
        );
      } else {
        await pushBridgeTemplate(bridgeSession.sessionToken, saved.sablonKodu, sablonJson);
      }
      await loadTemplates();
      setSaveFeedback({
        title: `Form Öğretmen Ajandası Sınavına Bağlandı!`,
        detail: `Sınav: ${bridgeSession.sinavAdi || bridgeSession.sinavId} • Şablon: ${saved.ad} (${saved.sablonKodu}) • Kayıt Yeri: mgtest Veritabanı + Öğretmen Ajandası Sınav Kaydı.`,
        nextStep: 'Artık yukarıdan "Form Oluştur" sekmesine geçip kağıtları yazdırabilir, sınav sonrası "Form Okut" ile sonuçları doğrudan aktarabilirsiniz.',
      });
    } catch (e: any) {
      Alert.alert('Köprü Hatası', e?.message || 'Şablon sınava bağlanamadı.');
    } finally {
      setPushingBridge(false);
    }
  };

  const handlePushResultsToBridge = async () => {
    if (!bridgeSession || !scanResponse?.results?.length) return;
    setPushingBridge(true);
    try {
      const inIframe = Platform.OS === 'web' && typeof window !== 'undefined' && window.parent !== window;
      if (inIframe) {
        window.parent.postMessage(
          {
            type: 'MGTEST_RESULTS_PUSHED',
            sinavId: bridgeSession.sinavId,
            sablonKodu: sablon.sablonKodu,
            results: scanResponse.results,
            count: scanResponse.results.length,
          },
          '*'
        );
      } else {
        await pushBridgeResults(
          bridgeSession.sessionToken,
          sablon.sablonKodu,
          scanResponse.results
        );
      }
      Alert.alert(
        'Aktarıldı',
        `${scanResponse.results.length} adet optik okuma sonucu doğrudan Öğretmen Ajandasına işlendi.`
      );
    } catch (e: any) {
      Alert.alert('Aktarım Hatası', e?.message || 'Sonuçlar aktarılamadı.');
    } finally {
      setPushingBridge(false);
    }
  };

  const getStudentKey = (s: OptikOgrenci, idx: number) => `${s.numara || idx}_${s.ad}_${s.soyad}`;

  const availableGrades = React.useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.sinif?.trim()) set.add(s.sinif.trim());
    });
    return Array.from(set).sort();
  }, [students]);

  const availableClasses = React.useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      const g = (s.sinif || '').trim();
      const sb = (s.sube || '').trim();
      if (filterGrade !== 'ALL' && g !== filterGrade) return;
      if (g || sb) set.add(`${g}${sb ? '-' + sb : ''}`);
    });
    return Array.from(set).sort();
  }, [students, filterGrade]);

  const filteredStudents = React.useMemo(() => {
    const q = studentFilterSearch.trim().toLowerCase();
    return students.filter((s, idx) => {
      const g = (s.sinif || '').trim();
      const sb = (s.sube || '').trim();
      const cls = `${g}${sb ? '-' + sb : ''}`;
      if (filterGrade !== 'ALL' && g !== filterGrade) return false;
      if (filterClass !== 'ALL' && cls !== filterClass) return false;
      if (excludedStudentKeys[getStudentKey(s, idx)]) return false;
      if (q) {
        const hay = `${s.numara} ${s.ad} ${s.soyad} ${cls}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, filterGrade, filterClass, excludedStudentKeys, studentFilterSearch]);

  const totalQuestions =
    sablon.bloklar && sablon.bloklar.length > 0
      ? sablon.bloklar.filter((b) => b.tip === 'soru').reduce((s, b) => s + (b.soruSayisi || 0), 0)
      : sablon.bolumler.reduce((s, b) => s + (b.soruSayisi || 0), 0);

  const ensureStudentInfoBlock = (bloks: NonNullable<OptikSablon['bloklar']>) => {
    const nextBloks = [...bloks];
    if (!nextBloks.some((b) => b.tip === 'ogrenci')) {
      const hiddenAlans = nextBloks.filter((b) => b.tip === 'alan' && b.fieldKey !== 'kitapcik');
      if (hiddenAlans.length > 0) {
        const minX = Math.min(...hiddenAlans.map((b) => b.x));
        const minY = Math.min(...hiddenAlans.map((b) => b.y));
        const maxX = Math.max(...hiddenAlans.map((b) => b.x + b.w));
        const maxY = Math.max(...hiddenAlans.map((b) => b.y + b.h));
        nextBloks.push({
          id: 'blk_stu_info',
          tip: 'ogrenci' as const,
          x: Number(minX.toFixed(4)),
          y: Number(minY.toFixed(4)),
          w: Number(Math.max(0.42, Math.min(0.75, maxX - minX)).toFixed(4)),
          h: Number(Math.max(0.09, Math.min(0.16, maxY - minY)).toFixed(4)),
          label: 'Öğrenci Bilgi Kutusu',
        });
      } else if (!nextBloks.some((b) => b.tip === 'metin')) {
        nextBloks.push({
          id: 'blk_stu_info',
          tip: 'ogrenci' as const,
          x: 0.03,
          y: 0.09,
          w: 0.56,
          h: 0.12,
          label: 'Öğrenci Bilgi Kutusu',
        });
      }
    }
    if (!nextBloks.some((b) => b.tip === 'qr')) {
      nextBloks.push({
        id: 'blk_qr',
        tip: 'qr' as const,
        x: 0.82,
        y: 0.02,
        w: 0.14,
        h: 0.13,
        label: 'QR Kod',
      });
    }
    return nextBloks;
  };

  const applyQuizSoruSayisi = (rawCount: number) => {
    const count = Math.max(1, Math.min(100, Math.round(rawCount)));
    const sutun: 1 | 2 | 3 = count > 45 ? 3 : count > 20 ? 2 : 1;
    setQuizSoruSayisi(count);
    setQuizSoruInput(String(count));
    setSablon((s) => {
      const mevcutBloklar = s.bloklar || [];
      const soruIdx = mevcutBloklar.findIndex((b) => b.tip === 'soru');
      const guncelBloklar =
        soruIdx >= 0
          ? mevcutBloklar.map((b, idx) =>
              idx === soruIdx ? { ...b, soruSayisi: count, sutunSayisi: sutun } : b
            )
          : [
              ...mevcutBloklar,
              {
                id: 'blk_q1',
                tip: 'soru' as const,
                x: 0.03,
                y: 0.45,
                w: 0.45,
                h: 0.50,
                label: 'Genel Test',
                soruSayisi: count,
                sutunSayisi: sutun,
                baslangicNo: 1,
                secenekSayisi: s.secenekSayisi,
              },
            ];
      const syncedBloklar = syncAutoBlockSizes(guncelBloklar, s);
      const syncedBolumler = syncedBloklar
        .filter((b) => b.tip === 'soru')
        .map((b) => ({ ad: b.label, soruSayisi: b.soruSayisi || count }));
      const nextAd =
        !s.ad || /^Kısa Quiz \(\d+ Soru\)$/.test(s.ad) ? `Kısa Quiz (${count} Soru)` : s.ad;
      return {
        ...s,
        ad: nextAd,
        bloklar: syncedBloklar,
        bolumler: syncedBolumler.length > 0 ? syncedBolumler : [{ ad: 'Genel Test', soruSayisi: count }],
      };
    });
  };

  const handleBloklarChange = (nextBloklar: NonNullable<OptikSablon['bloklar']>) => {
    const syncedBolumler = nextBloklar
      .filter((b) => b.tip === 'soru')
      .map((b) => ({ ad: b.label, soruSayisi: b.soruSayisi || 20 }));
    setSablon((s) => ({
      ...s,
      bloklar: nextBloklar,
      bolumler: syncedBolumler.length > 0 ? syncedBolumler : s.bolumler,
    }));
  };

  const handleSaveTemplate = async (forceNew = false) => {
    if (!sablon.ad.trim()) {
      Alert.alert('Eksik Bilgi', 'Lütfen şablon adını girin.');
      return;
    }
    if (totalQuestions <= 0) {
      Alert.alert('Eksik Bilgi', 'En az 1 soru bölümü eklemelisiniz.');
      return;
    }
    setSavingTpl(true);
    try {
      const payload: OptikSablon = forceNew
        ? {
            ...sablon,
            id: undefined,
            sablonKodu: `OPT-${(sablon.preset || 'CST').toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`,
          }
        : sablon;
      const saved = await saveOptikTemplate(payload, user);
      setSablon(saved);
      await loadTemplates();
      setSaveFeedback({
        title: `${forceNew ? 'Yeni Form Şablonu Eklendi' : 'Form Şablonu Kaydedildi'}: ${saved.ad}`,
        detail: `Kodu: ${saved.sablonKodu} • Kayıt Yeri: Sunucu Veritabanı (Kalıcı) + Bu Cihaz. Aşağıdaki "Kayıtlı Şablonlar" listesinden istediğiniz zaman tekrar yükleyebilirsiniz.`,
        nextStep: bridgeSession
          ? 'Bu formu Öğretmen Ajandası sınavına bağlamak için aşağıdaki yeşil "Şablonu Sınava Bağla" butonuna basın.'
          : 'Yazdırmak için yukarıdaki "2. Form Oluştur" sekmesine geçin.',
      });
    } catch (e: any) {
      Alert.alert('Hata', e?.message || 'Şablon kaydedilemedi.');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleDeleteTemplate = async (tpl: OptikSablon) => {
    await deleteOptikTemplate(tpl);
    await loadTemplates();
  };

  const handleImportStudentsExcel = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
        ],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];

      let wb: XLSX.WorkBook;
      if (Platform.OS === 'web') {
        const resp = await fetch(asset.uri);
        const buf = await resp.arrayBuffer();
        wb = XLSX.read(buf, { type: 'array' });
      } else {
        const b64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        wb = XLSX.read(b64, { type: 'base64' });
      }

      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet);
      const parsed: OptikOgrenci[] = rows
        .map((r) => {
          const norm: Record<string, string> = {};
          Object.keys(r).forEach((k) => {
            norm[k.trim().toLowerCase()] = String(r[k] ?? '').trim();
          });
          return {
            ad: norm['ad'] || norm['adı'] || norm['adi'] || '',
            soyad: norm['soyad'] || norm['soyadı'] || norm['soyadi'] || '',
            numara: norm['numara'] || norm['no'] || norm['öğrenci no'] || norm['ogrenci no'] || '',
            sinif: norm['sınıf'] || norm['sinif'] || '',
            sube: norm['şube'] || norm['sube'] || '',
          };
        })
        .filter((s) => s.ad || s.soyad || s.numara);

      if (parsed.length === 0) {
        Alert.alert('Boş Excel', 'Ad, Soyad, Numara, Sınıf/Şube sütunları bulunamadı.');
        return;
      }
      setStudents(parsed);
      setSablon((s) => ({
        ...s,
        kisiyeOzelMi: true,
        bloklar: ensureStudentInfoBlock(s.bloklar || []),
      }));
      Alert.alert('Öğrenciler Yüklendi', `${parsed.length} öğrenci için kişiye özel form hazır.`);
    } catch (e: any) {
      Alert.alert('Excel Hatası', e?.message || 'Öğrenci listesi okunamadı.');
    }
  };

  const handlePrintOrPdf = async () => {
    if (hasDesignError) {
      Alert.alert('Tasarım Hatası', 'Çakışan veya sayfa dışına taşan (kırmızı) alanları düzeltmeden baskı alamazsınız.');
      return;
    }
    const targetStudents = sablon.kisiyeOzelMi ? filteredStudents : undefined;
    if (sablon.kisiyeOzelMi && (!targetStudents || targetStudents.length === 0)) {
      Alert.alert('Öğrenci Seçilmedi', 'Kişiye özel form basmak için en az bir öğrenci seçili olmalıdır.');
      return;
    }
    const html = buildPrintableOptikHtml(sablon, targetStudents);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window.open('', '_blank');
      if (!win) {
        Alert.alert('Uyarı', 'Lütfen tarayıcıda açılır pencere (pop-up) izni verin.');
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
      setTimeout(() => {
        win.focus();
        win.print();
      }, 600);
      return;
    }

    try {
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf' });
      } else {
        Alert.alert('PDF Oluşturuldu', uri);
      }
    } catch (e: any) {
      Alert.alert('PDF Hatası', e?.message || 'Form PDF olarak oluşturulamadı.');
    }
  };

  const handleDownloadHtml = () => {
    if (hasDesignError) {
      Alert.alert('Tasarım Hatası', 'Çakışan veya sayfa dışına taşan (kırmızı) alanları düzeltmeden indiremezsiniz.');
      return;
    }
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const targetStudents = sablon.kisiyeOzelMi ? filteredStudents : undefined;
    if (sablon.kisiyeOzelMi && (!targetStudents || targetStudents.length === 0)) {
      Alert.alert('Öğrenci Seçilmedi', 'Kişiye özel form basmak için en az bir öğrenci seçili olmalıdır.');
      return;
    }
    const html = buildPrintableOptikHtml(sablon, targetStudents);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sablon.sablonKodu || 'optik_form'}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePickScanImages = async (useCamera: boolean) => {
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('İzin Gerekli', 'Kamera izni verilmedi.');
          return;
        }
      }
      const res = useCamera
        ? await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.92, base64: true })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: true,
            quality: 0.9,
            base64: true,
          });
      if (res.canceled || !res.assets?.length) return;

      const added: { fileName: string; base64Data: string }[] = [];
      for (let i = 0; i < res.assets.length; i++) {
        const a = res.assets[i];
        const b64 = a.base64 ? `data:image/jpeg;base64,${a.base64}` : a.uri;
        if (b64) {
          added.push({
            fileName: a.fileName || `form_${queuedImages.length + i + 1}.jpg`,
            base64Data: b64,
          });
        }
      }
      const nextStartIdx = queuedImages.length;
      setQueuedImages((prev) => [...prev, ...added]);
      if (useCamera && added.length === 1 && Platform.OS === 'web') {
        setCropQueueIdx(nextStartIdx);
      }
    } catch (e: any) {
      Alert.alert('Görsel Hatası', e?.message || 'Form görselleri seçilemedi.');
    }
  };

  const handlePickScanPdf = async () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') {
      Alert.alert('Bilgi', 'Çok sayfalı PDF okutma şu an web tarayıcısı üzerinden desteklenmektedir.');
      return;
    }
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;

      setPdfLoading(true);
      const asset = res.assets[0];
      const resp = await fetch(asset.uri);
      const buf = await resp.arrayBuffer();

      const pdfjsLib: any = await import('pdfjs-dist');
      if (pdfjsLib.GlobalWorkerOptions) {
        pdfjsLib.GlobalWorkerOptions.workerSrc =
          typeof window !== 'undefined' && window.location.pathname.startsWith('/mgtest')
            ? '/mgtest/pdf.worker.min.js'
            : '/pdf.worker.min.js';
      }

      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      const baseName = (asset.name || 'tarama.pdf').replace(/\.pdf$/i, '');
      const added: { fileName: string; base64Data: string }[] = [];

      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const viewport = page.getViewport({ scale: 2.0 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, viewport }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        added.push({
          fileName: `${baseName}_sayfa_${p}.jpg`,
          base64Data: dataUrl,
        });
      }

      if (added.length > 0) {
        setQueuedImages((prev) => [...prev, ...added]);
        Alert.alert('PDF Hazır', `${added.length} sayfa okutma kuyruğuna eklendi.`);
      }
    } catch (e: any) {
      Alert.alert('PDF Hatası', e?.message || 'PDF sayfaları görsele dönüştürülemedi.');
    } finally {
      setPdfLoading(false);
    }
  };

  const decodeQrFromBase64 = async (base64Data: string): Promise<string | undefined> => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || typeof Image === 'undefined') {
      return undefined;
    }
    try {
      const jsQrFn: any =
        typeof jsQR === 'function'
          ? jsQR
          : typeof (jsQR as any)?.default === 'function'
          ? (jsQR as any).default
          : null;

      const src = base64Data.startsWith('data:') ? base64Data : `data:image/jpeg;base64,${base64Data}`;
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = document.createElement('img');
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = src;
      });
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) return undefined;

      // 1) Tarayıcı yerleşik BarcodeDetector varsa doğrudan dene (Chrome/Edge)
      if (typeof (window as any).BarcodeDetector === 'function') {
        try {
          const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
          const detected = await detector.detect(img);
          if (Array.isArray(detected) && detected.length > 0 && detected[0]?.rawValue) {
            return String(detected[0].rawValue);
          }
        } catch {}
      }

      if (!jsQrFn) return undefined;

      const scanRegion = (sx: number, sy: number, sw: number, sh: number, upsample = 1.5): string | undefined => {
        const maxDim = 1600;
        const scale = Math.min(upsample, maxDim / Math.max(sw, sh));
        const pad = 24;
        const cw = Math.max(1, Math.round(sw * scale)) + pad * 2;
        const ch = Math.max(1, Math.round(sh * scale)) + pad * 2;
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, sx, sy, sw, sh, pad, pad, cw - pad * 2, ch - pad * 2);
        const imgData = ctx.getImageData(0, 0, cw, ch);
        const direct = jsQrFn(imgData.data, cw, ch, { inversionAttempts: 'attemptBoth' });
        if (direct?.data) return direct.data;

        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = lum < 140 ? 0 : 255;
          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
        }
        const boosted = jsQrFn(d, cw, ch, { inversionAttempts: 'attemptBoth' });
        return boosted?.data;
      };

      return (
        scanRegion(Math.floor(w * 0.48), 0, Math.ceil(w * 0.52), h, 2.0) ||
        scanRegion(0, 0, w, Math.ceil(h * 0.55), 2.0) ||
        scanRegion(0, Math.floor(h * 0.45), w, Math.ceil(h * 0.55), 2.0) ||
        scanRegion(Math.floor(w * 0.70), 0, Math.ceil(w * 0.30), Math.ceil(h * 0.28), 2.5) ||
        scanRegion(Math.floor(w * 0.55), 0, Math.ceil(w * 0.45), Math.ceil(h * 0.45), 2.0) ||
        scanRegion(0, 0, Math.ceil(w * 0.52), h, 2.0) ||
        scanRegion(0, Math.floor(h * 0.55), Math.ceil(w * 0.45), Math.ceil(h * 0.45), 2.0) ||
        scanRegion(Math.floor(w * 0.55), Math.floor(h * 0.55), Math.ceil(w * 0.45), Math.ceil(h * 0.45), 2.0) ||
        scanRegion(0, Math.floor(h * 0.45), Math.ceil(w * 0.42), Math.ceil(h * 0.55), 2.0) ||
        scanRegion(0, 0, w, h, 1.5)
      );
    } catch (err) {
      console.warn('QR okuma hatası:', err);
      return undefined;
    }
  };

  const sanitizeAnswerKey = (raw: string): string =>
    (raw || '').toUpperCase().replace(/[^A-E]/g, '');

  const applyManualAnswerKey = (silent = false): boolean => {
    const cleanA = sanitizeAnswerKey(manualKeys.A);
    const cleanB = manualGrupCount >= 2 ? sanitizeAnswerKey(manualKeys.B) : '';
    const cleanC = manualGrupCount >= 3 ? sanitizeAnswerKey(manualKeys.C) : '';
    const cleanD = manualGrupCount >= 4 ? sanitizeAnswerKey(manualKeys.D) : '';
    setManualKeys({ A: cleanA, B: cleanB, C: cleanC, D: cleanD });

    if (!cleanA) {
      if (!silent) Alert.alert('Anahtar Boş', 'Lütfen en azından A kitapçığı için geçerli şıklar (A-E) girin.');
      return false;
    }

    const manualItem: SavedTestItem = {
      id: -999,
      kullaniciId: user?.id || 0,
      testAdi: 'Manuel Cevap Anahtarı',
      soruSayisi: cleanA.length,
      grupSayisi: manualGrupCount,
      cevapAnahtariA: cleanA,
      cevapAnahtariB: cleanB,
      cevapAnahtariC: cleanC,
      cevapAnahtariD: cleanD,
    };
    setSavedTests((prev) => [manualItem, ...prev.filter((x) => x.id !== -999)]);
    setSelectedSavedTestId(-999);
    if (!silent) {
      Alert.alert(
        'Manuel Anahtar Hazır',
        `${manualGrupCount} kitapçık için geçersiz karakterler temizlendi (${cleanA.length} soru) ve değerlendirmeye seçildi.`
      );
    }
    return true;
  };

  const handleExportSablonJson = async (target: OptikSablon) => {
    try {
      const jsonStr = JSON.stringify(target, null, 2);
      const safeName = (target.ad || target.sablonKodu || 'optik_form')
        .replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ_-]/g, '_');
      const fileName = `${safeName}.json`;
      if (Platform.OS === 'web') {
        const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } else {
        const uri = `${FileSystem.documentDirectory}${fileName}`;
        await FileSystem.writeAsStringAsync(uri, jsonStr, { encoding: FileSystem.EncodingType.UTF8 });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, {
            mimeType: 'application/json',
            dialogTitle: 'Optik Form Şablonunu Paylaş / Kaydet',
          });
        } else {
          Alert.alert('Kaydedildi', `Dosya cihazınıza kaydedildi: ${fileName}`);
        }
      }
    } catch (e: any) {
      Alert.alert('JSON Dışa Aktarma Hatası', e?.message || 'Şablon dışa aktarılamadı.');
    }
  };

  const handleImportSablonJson = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      let rawText = '';
      if (Platform.OS === 'web') {
        if ((asset as any).file && typeof (asset as any).file.text === 'function') {
          rawText = await (asset as any).file.text();
        } else {
          const resp = await fetch(asset.uri);
          rawText = await resp.text();
        }
      } else {
        rawText = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      }
      const parsed = JSON.parse(rawText) as OptikSablon;
      if (!parsed || !Array.isArray(parsed.bolumler) || !parsed.kagitBoyutu) {
        Alert.alert('Geçersiz Dosya', 'Seçilen JSON dosyası geçerli bir optik form şablonu değil.');
        return;
      }
      const synced: OptikSablon = {
        ...parsed,
        bloklar: parsed.bloklar ? syncAutoBlockSizes(parsed.bloklar, parsed) : parsed.bloklar,
      };
      setSablon(synced);
      try {
        await saveOptikTemplate(synced, user);
        const list = await getOptikTemplates(user);
        setTemplates(list);
      } catch {
        // Cihaza/DB'ye kayıt başarısız olsa bile aktif tasarıma yüklendi
      }
      Alert.alert('Şablon Yüklendi', `"${synced.ad || synced.sablonKodu}" şablonu JSON dosyasından yüklendi.`);
    } catch (e: any) {
      Alert.alert('JSON Yükleme Hatası', e?.message || 'JSON dosyası okunamadı.');
    }
  };

  const handleRunScan = async (
    overrideImages?: { fileName: string; base64Data: string }[],
    forceReplaceResults = false
  ) => {
    const imagesToScan = overrideImages ?? queuedImages;
    if (imagesToScan.length === 0) {
      Alert.alert('Form Yok', 'Önce en az bir taranmış optik form görseli seçin.');
      return;
    }
    if (manualKeyOpen && sanitizeAnswerKey(manualKeys.A).length > 0) {
      applyManualAnswerKey(true);
    }
    setScanning(true);
    try {
      const decodedList: (DecodedMiniOptikQr | null)[] = [];
      const enriched = await Promise.all(
        imagesToScan.map(async (item, idx) => {
          const rawQr = (readStudentFromQr || readKeyFromQr)
            ? await decodeQrFromBase64(item.base64Data)
            : undefined;
          const mini = rawQr && readKeyFromQr ? decodeMiniOptikQr(rawQr) : null;
          decodedList[idx] = mini;
          return {
            ...item,
            qrData: mini ? undefined : (readStudentFromQr ? rawQr : undefined),
          };
        })
      );

      const firstMini = decodedList.find((x): x is DecodedMiniOptikQr => x !== null) || null;
      const lockedMini = decodedList.find(
        (m) =>
          m &&
          m.izinModu === 'USR' &&
          m.olusturanKullaniciAdi &&
          m.olusturanKullaniciAdi.trim().toLowerCase() !== (user?.kullaniciAdi || '').trim().toLowerCase()
      );
      if (lockedMini) {
        Alert.alert(
          'Yetkisiz Okuma',
          `Bu testin QR kodu yalnızca testi oluşturan kullanıcı (@${lockedMini.olusturanKullaniciAdi}) tarafından okutulabilecek şekilde kilitlenmiştir.`
        );
        return;
      }
      const effectiveSablon: OptikSablon = {
        ...(firstMini ? buildMiniOptikSablon(firstMini) : sablon),
        okumaDerinligi,
      };

      if (firstMini) {
        const keyMap: Record<string, string> = {};
        let maxQ = firstMini.soruSayisi;
        for (const m of decodedList) {
          if (!m) continue;
          keyMap[m.kitapcik || 'A'] = m.cevapAnahtari;
          if (m.soruSayisi > maxQ) maxQ = m.soruSayisi;
        }
        const grupSayisi = Math.max(1, Object.keys(keyMap).length) as 1 | 2 | 3 | 4;
        const qrTestItem: SavedTestItem = {
          id: -998,
          kullaniciId: user?.id || 0,
          testAdi: `QR Şifreli Mini Optik (${maxQ} Soru)`,
          soruSayisi: maxQ,
          grupSayisi,
          cevapAnahtariA: keyMap['A'] || firstMini.cevapAnahtari,
          cevapAnahtariB: keyMap['B'] || '',
          cevapAnahtariC: keyMap['C'] || '',
          cevapAnahtariD: keyMap['D'] || '',
        };
        setSavedTests((prev) => [qrTestItem, ...prev.filter((x) => x.id !== -998)]);
        setSelectedSavedTestId(-998);
      }

      const resp = await scanOptikImages(effectiveSablon, enriched, separator, readStudentFromQr);
      const mappedResults = resp.results.map((r, idx) => {
        const miniForRow = decodedList[idx];
        const baseRow = miniForRow ? { ...r, kitapcik: miniForRow.kitapcik || r.kitapcik } : r;
        if (!lookupStudentNameByNumber || students.length === 0 || !baseRow.numara?.trim()) return baseRow;
        const cleanNo = baseRow.numara.trim();
        const noZero = cleanNo.replace(/^0+/, '');
        const match = students.find((s) => {
          const sNo = (s.numara || '').trim();
          return sNo === cleanNo || (noZero && sNo.replace(/^0+/, '') === noZero);
        });
        if (!match) return baseRow;
        const cls = `${match.sinif || ''}${match.sube || ''}`.trim();
        return {
          ...baseRow,
          ad: match.ad || baseRow.ad,
          soyad: match.soyad || baseRow.soyad,
          sinif: cls || baseRow.sinif,
        };
      });
      const sep = separator || ';';
      const mappedDelimited = mappedResults
        .map((r) => [r.numara, `${r.ad} ${r.soyad}`.trim(), r.sinif, r.kitapcik || 'A', r.tumCevaplar].join(sep))
        .join('\n');
      const mappedFixed = mappedResults
        .map(
          (r) =>
            (r.numara || '').padEnd(10, ' ').slice(0, 10) +
            `${r.ad} ${r.soyad}`.trim().padEnd(30, ' ').slice(0, 30) +
            (r.sinif || '').padEnd(6, ' ').slice(0, 6) +
            (r.kitapcik || 'A').padEnd(1, ' ').slice(0, 1) +
            (r.tumCevaplar || '')
        )
        .join('\n');
      const finalResp = {
        results: mappedResults,
        delimitedTxt: mappedDelimited,
        fixedTxt: mappedFixed,
      };
      setScanResponse((prev) => {
        if (cumulativeMode && !forceReplaceResults && prev && prev.results.length > 0) {
          return {
            results: [...prev.results, ...finalResp.results],
            fixedTxt: [prev.fixedTxt, finalResp.fixedTxt].filter(Boolean).join('\n'),
            delimitedTxt: [prev.delimitedTxt, finalResp.delimitedTxt].filter(Boolean).join('\n'),
          };
        }
        return finalResp;
      });
      if (overrideImages) {
        setLastScannedImages(imagesToScan);
      } else if (cumulativeMode) {
        setLastScannedImages((prev) => [...prev, ...imagesToScan]);
        setQueuedImages([]);
      } else {
        setLastScannedImages(imagesToScan);
      }
    } catch (e: any) {
      Alert.alert('Okuma Hatası', e?.message || 'Optik formlar okunamadı.');
    } finally {
      setScanning(false);
    }
  };

  const handleDeleteScanResult = (idx: number) => {
    setScanResponse((prev) => {
      if (!prev) return null;
      const target = prev.results[idx];
      if (!target) return prev;
      let okIdxToRemove = -1;
      if (target.basarili) {
        okIdxToRemove = prev.results.slice(0, idx).filter((x) => x.basarili).length;
      }
      const nextResults = prev.results.filter((_, i) => i !== idx);
      const filterLine = (txt: string) => {
        if (okIdxToRemove < 0 || !txt) return txt;
        const lines = txt.split(/\r?\n/).filter((l) => l.length > 0);
        return lines.filter((_, i) => i !== okIdxToRemove).join('\n');
      };
      return {
        results: nextResults,
        fixedTxt: filterLine(prev.fixedTxt),
        delimitedTxt: filterLine(prev.delimitedTxt),
      };
    });
  };

  const activeTxtContent = scanResponse
    ? txtFormat === 'fixed'
      ? scanResponse.fixedTxt
      : scanResponse.delimitedTxt.replace(/;/g, separator)
    : '';

  const handleExportTxt = async () => {
    if (!activeTxtContent) {
      Alert.alert('Veri Yok', 'Önce optik formları okutun.');
      return;
    }
    const fileName = `${sablon.sablonKodu || 'optik_sonuclar'}_${txtFormat}.txt`;

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const blob = new Blob([activeTxtContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    try {
      const path = `${FileSystem.documentDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(path, activeTxtContent, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'text/plain' });
      } else {
        Alert.alert('Kaydedildi', path);
      }
    } catch (e: any) {
      Alert.alert('Hata', e?.message || 'TXT dosyası oluşturulamadı.');
    }
  };

  return (
    <View style={styles.root}>
      {/* Üst 3'lü Buton Grubu */}
      <View style={styles.segmentWrap}>
        {(
          [
            { key: 'design', label: 'Form Tasarla', icon: 'create-outline' },
            { key: 'generate', label: 'Form Oluştur', icon: 'print-outline' },
            { key: 'scan', label: 'Form Okut', icon: 'scan-outline' },
          ] as { key: OptikSubMode; label: string; icon: any }[]
        ).map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.segmentBtn, subMode === tab.key && styles.segmentBtnActive]}
            onPress={() => setSubMode(tab.key)}
          >
            <Ionicons
              name={tab.icon}
              size={16}
              color={subMode === tab.key ? '#fff' : '#334155'}
            />
            <Text style={[styles.segmentText, subMode === tab.key && styles.segmentTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        {subMode === 'design' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Hazır Şablonlar (Tek Tıkla Yükle)</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'quiz', label: `Quiz (${quizSoruSayisi} Soru)` },
                    { key: 'tyt', label: 'TYT (120 Soru)' },
                    { key: 'ayt', label: 'AYT (160 Soru)' },
                    { key: 'custom', label: 'Özel Form' },
                  ] as { key: OptikPreset; label: string }[]
                ).map((p) => (
                  <TouchableOpacity
                    key={p.key}
                    style={[styles.chip, sablon.preset === p.key && styles.chipActive]}
                    onPress={() =>
                      setSablon(
                        p.key === 'quiz'
                          ? createPresetSablon('quiz', quizSoruSayisi)
                          : createPresetSablon(p.key)
                      )
                    }
                  >
                    <Text style={[styles.chipText, sablon.preset === p.key && styles.chipTextActive]}>
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {sablon.preset === 'quiz' && (
                <View style={{ marginTop: 10 }}>
                  <Text style={styles.label}>Quiz Soru Sayısı</Text>
                  <View style={[styles.chipRow, { alignItems: 'center' }]}>
                    {[5, 10, 15, 20, 25, 30, 40, 50].map((qCount) => (
                      <TouchableOpacity
                        key={qCount}
                        style={[styles.chip, quizSoruSayisi === qCount && styles.chipActive]}
                        onPress={() => applyQuizSoruSayisi(qCount)}
                      >
                        <Text style={[styles.chipText, quizSoruSayisi === qCount && styles.chipTextActive]}>
                          {qCount}
                        </Text>
                      </TouchableOpacity>
                    ))}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 12, color: '#475569', fontWeight: '600' }}>Özel:</Text>
                      <TextInput
                        style={[styles.input, { width: 64, marginBottom: 0, textAlign: 'center', paddingVertical: 5 }]}
                        value={quizSoruInput}
                        onChangeText={(txt) => {
                          const cleaned = txt.replace(/[^0-9]/g, '');
                          setQuizSoruInput(cleaned);
                          const parsed = parseInt(cleaned, 10);
                          if (!Number.isNaN(parsed) && parsed >= 1) {
                            applyQuizSoruSayisi(parsed);
                          }
                        }}
                        keyboardType="number-pad"
                        maxLength={3}
                        placeholder="20"
                      />
                    </View>
                  </View>
                </View>
              )}

              <Text style={styles.label}>Şablon Adı</Text>
              <TextInput
                style={styles.input}
                value={sablon.ad}
                onChangeText={(v) => setSablon((s) => ({ ...s, ad: v }))}
                placeholder="Örn: 9. Sınıf Matematik Quiz"
              />

              <Text style={styles.label}>Okul / Kurum Adı (İsteğe Bağlı)</Text>
              <TextInput
                style={styles.input}
                value={sablon.okulAdi || ''}
                onChangeText={(v) => setSablon((s) => ({ ...s, okulAdi: v }))}
                placeholder="Örn: Atatürk Anadolu Lisesi"
              />

              <Text style={styles.label}>Sınav Bilgilendirme Notu (İsteğe Bağlı)</Text>
              <TextInput
                style={styles.input}
                value={sablon.bilgilendirmeNotu || ''}
                onChangeText={(v) => setSablon((s) => ({ ...s, bilgilendirmeNotu: v }))}
                placeholder="Örn: Süre 135 dk. Yanlışlar doğruları götürmez."
              />

              <Text style={styles.label}>Kağıt Boyutu</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'A4', label: 'A4 Tam' },
                    { key: 'A5', label: 'A5' },
                    { key: 'A4_YARIM', label: 'Yarım A4' },
                  ] as { key: KagitBoyutu; label: string }[]
                ).map((k) => (
                  <TouchableOpacity
                    key={k.key}
                    style={[styles.chip, sablon.kagitBoyutu === k.key && styles.chipActive]}
                    onPress={() =>
                      setSablon((s) => {
                        const next = {
                          ...s,
                          kagitBoyutu: k.key,
                          sayfaYonu: k.key === 'A4_YARIM' && !s.sayfaYonu ? ('yatay' as SayfaYonu) : s.sayfaYonu || 'dikey',
                        };
                        return { ...next, bloklar: syncAutoBlockSizes(next.bloklar || [], next) };
                      })
                    }
                  >
                    <Text
                      style={[styles.chipText, sablon.kagitBoyutu === k.key && styles.chipTextActive]}
                    >
                      {k.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Sayfa Yönü</Text>
              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'dikey', label: 'Dikey (Portrait)' },
                    { key: 'yatay', label: 'Yatay (Landscape)' },
                  ] as { key: SayfaYonu; label: string }[]
                ).map((y) => {
                  const activeDir = sablon.sayfaYonu || (sablon.kagitBoyutu === 'A4_YARIM' ? 'yatay' : 'dikey');
                  return (
                    <TouchableOpacity
                      key={y.key}
                      style={[styles.chip, activeDir === y.key && styles.chipActive]}
                      onPress={() =>
                        setSablon((s) => {
                          const next = { ...s, sayfaYonu: y.key };
                          return { ...next, bloklar: syncAutoBlockSizes(next.bloklar || [], next) };
                        })
                      }
                    >
                      <Text
                        style={[styles.chipText, activeDir === y.key && styles.chipTextActive]}
                      >
                        {y.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Şık Sayısı</Text>
                  <View style={styles.chipRow}>
                    {([4, 5] as const).map((n) => (
                      <TouchableOpacity
                        key={n}
                        style={[styles.chip, sablon.secenekSayisi === n && styles.chipActive]}
                        onPress={() => setSablon((s) => ({ ...s, secenekSayisi: n }))}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            sablon.secenekSayisi === n && styles.chipTextActive,
                          ]}
                        >
                          {n} Şık
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Baloncuk Boyutu</Text>
                  <View style={styles.chipRow}>
                    {(
                      [
                        { key: 'kucuk', label: 'Küçük' },
                        { key: 'orta', label: 'Orta' },
                        { key: 'buyuk', label: 'Büyük' },
                      ] as { key: BaloncukBoyutu; label: string }[]
                    ).map((b) => (
                      <TouchableOpacity
                        key={b.key}
                        style={[styles.chip, sablon.baloncukBoyutu === b.key && styles.chipActive]}
                        onPress={() => setSablon((s) => ({ ...s, baloncukBoyutu: b.key }))}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            sablon.baloncukBoyutu === b.key && styles.chipTextActive,
                          ]}
                        >
                          {b.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Kişiye Özel Form (Excel Öğrenci Listesi)</Text>
              <View style={styles.fieldRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Öğrenci bilgilerini formda metin olarak bas</Text>
                  <Text style={{ fontSize: 11, color: '#64748b' }}>
                    Açıkken Ad/Soyad/No baloncukları gizlenir; öğrenci bilgileri tasarımınızdaki Öğrenci veya Metin/Bilgi kutusunun içine yazılır.
                  </Text>
                </View>
                <Switch
                  value={!!sablon.kisiyeOzelMi}
                  onValueChange={(val) =>
                    setSablon((s) => ({
                      ...s,
                      kisiyeOzelMi: val,
                      bloklar: val ? ensureStudentInfoBlock(s.bloklar || []) : s.bloklar,
                    }))
                  }
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <TouchableOpacity style={styles.secondaryBtn} onPress={handleImportStudentsExcel}>
                  <Ionicons name="document-outline" size={16} color="#1e3a8a" />
                  <Text style={styles.secondaryBtnText}>Excel Yükle (Ad, Soyad, Sınıf, Şube, No)</Text>
                </TouchableOpacity>
                {students.length > 0 && (
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#15803d' }}>
                    {students.length} öğrenci hazır
                  </Text>
                )}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Görsel Form Yerleşimi (Sürükle-Bırak & Boyutlandır) — {totalQuestions} Soru
              </Text>
              <Text style={{ fontSize: 12, color: '#475569' }}>
                Kutuları sürükleyip taşıyın, seçili kutunun sağ-alt köşesinden büyütüp küçültün; sağ panelden alan türünü ve hane sayısını belirleyin.
              </Text>
              <OptikDesignerCanvas
                kagitBoyutu={sablon.kagitBoyutu}
                sayfaYonu={sablon.sayfaYonu}
                onChangeSayfaYonu={(dir) =>
                  setSablon((s) => {
                    const next = { ...s, sayfaYonu: dir };
                    return { ...next, bloklar: syncAutoBlockSizes(next.bloklar || [], next) };
                  })
                }
                secenekSayisi={sablon.secenekSayisi}
                balonCapMm={getEffectiveBubbleParams(sablon).capMm}
                yatayBoslukMm={getEffectiveBubbleParams(sablon).yatayMm}
                duseyBoslukMm={getEffectiveBubbleParams(sablon).duseyMm}
                onChangeBubbleMetrics={(patch) =>
                  setSablon((s) => {
                    const next = { ...s, ...patch };
                    return { ...next, bloklar: syncAutoBlockSizes(next.bloklar || [], next) };
                  })
                }
                bloklar={sablon.bloklar || []}
                onChange={handleBloklarChange}
                onValidationChange={setHasDesignError}
              />

              {saveFeedback && (
                <View style={{ backgroundColor: '#ecfdf5', borderWidth: 1.5, borderColor: '#34d399', borderRadius: 10, padding: 12, gap: 4 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#065f46' }}>{saveFeedback.title}</Text>
                  <Text style={{ fontSize: 12, color: '#047857' }}>{saveFeedback.detail}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0f766e', marginTop: 2 }}>
                    Sonraki Adım: {saveFeedback.nextStep}
                  </Text>
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {sablon.id ? (
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, minWidth: 160 }]}
                    onPress={() => handleSaveTemplate(false)}
                    disabled={savingTpl}
                  >
                    {savingTpl ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <>
                        <Ionicons name="save-outline" size={18} color="#fff" />
                        <Text style={styles.primaryBtnText}>Mevcut Şablonu Güncelle</Text>
                      </>
                    )}
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={[styles.primaryBtn, { flex: 1, minWidth: 170, backgroundColor: sablon.id ? '#0f766e' : '#1e3a8a' }]}
                  onPress={() => handleSaveTemplate(true)}
                  disabled={savingTpl}
                >
                  {savingTpl ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="add-circle-outline" size={18} color="#fff" />
                      <Text style={styles.primaryBtnText}>
                        {sablon.id ? 'Yeni Şablon Olarak Kaydet' : 'Şablonu Kaydet (DB + Yerel)'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1 }]}
                  onPress={() => handleExportSablonJson(sablon)}
                >
                  <Ionicons name="download-outline" size={16} color="#1e3a8a" />
                  <Text style={styles.secondaryBtnText}>JSON Dışa Aktar</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1 }]}
                  onPress={handleImportSablonJson}
                >
                  <Ionicons name="cloud-upload-outline" size={16} color="#1e3a8a" />
                  <Text style={styles.secondaryBtnText}>JSON Yükle</Text>
                </TouchableOpacity>
              </View>

              {bridgeSession && (
                <TouchableOpacity
                  style={[styles.primaryBtn, { backgroundColor: '#0f766e', marginTop: 8 }]}
                  onPress={handleLinkTemplateToBridge}
                  disabled={pushingBridge}
                >
                  {pushingBridge ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="link-outline" size={18} color="#fff" />
                      <Text style={styles.primaryBtnText}>Şablonu Sınava Bağla (Öğretmen Ajandası)</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>

            {templates.length > 0 && (
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={styles.cardTitle}>Kayıtlı Şablonlar ({templates.length})</Text>
                  <TouchableOpacity
                    onPress={() => setSablon(createPresetSablon('custom'))}
                    style={{ backgroundColor: '#eff6ff', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: '#bfdbfe' }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1e3a8a' }}>+ Yeni Taslak</Text>
                  </TouchableOpacity>
                </View>
                {templates.map((tpl) => {
                  const qTotal =
                    tpl.bloklar && tpl.bloklar.length > 0
                      ? tpl.bloklar.filter((b) => b.tip === 'soru').reduce((s, b) => s + (b.soruSayisi || 0), 0)
                      : tpl.bolumler.reduce((s, b) => s + b.soruSayisi, 0);
                  const isActive =
                    (sablon.id && tpl.id && sablon.id === tpl.id) ||
                    (!sablon.id && sablon.sablonKodu === tpl.sablonKodu);
                  return (
                    <View
                      key={tpl.id ? `tpl_${tpl.id}` : tpl.sablonKodu}
                      style={[
                        styles.savedTplRow,
                        isActive && { backgroundColor: '#eff6ff', borderRadius: 8, paddingHorizontal: 8 },
                      ]}
                    >
                      <TouchableOpacity style={{ flex: 1 }} onPress={() => setSablon(tpl)}>
                        <Text style={styles.savedTplTitle}>{tpl.ad}</Text>
                        <Text style={styles.savedTplSub}>
                          {tpl.sablonKodu} • {tpl.kagitBoyutu} • {qTotal} soru ({tpl.secenekSayisi} şık)
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleExportSablonJson(tpl)} style={{ marginRight: 10 }}>
                        <Ionicons name="download-outline" size={18} color="#1e3a8a" />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDeleteTemplate(tpl)}>
                        <Ionicons name="trash-outline" size={18} color="#dc2626" />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}

        {subMode === 'generate' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Optik Form Oluştur ve Yazdır</Text>
            <Text style={styles.infoText}>
              Seçili Şablon: <Text style={{ fontWeight: '800' }}>{sablon.ad}</Text> ({sablon.sablonKodu})
            </Text>
            <Text style={styles.infoText}>
              Kağıt: {sablon.kagitBoyutu} • Toplam {totalQuestions} soru • {sablon.secenekSayisi} şık
            </Text>
            <View style={styles.qrPreviewBox}>
              <Ionicons name="qr-code-outline" size={28} color="#1e3a8a" />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: '#1e3a8a', fontSize: 12 }}>
                  Forma Gömülecek QR & 4 Köşe Hizalama İşareti
                </Text>
                <Text style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                  {buildCompactQrPayload(sablon)}
                </Text>
              </View>
            </View>

            {hasDesignError && (
              <View style={{ backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca', borderRadius: 10, padding: 10 }}>
                <Text style={{ color: '#b91c1c', fontSize: 12, fontWeight: '700' }}>
                  Tasarımda çakışan veya sayfa dışına taşan (kırmızı) alanlar var. Hatalı baskıyı önlemek için yazdırma kilitlendi — lütfen Form Tasarla sekmesinde düzeltin.
                </Text>
              </View>
            )}

            {sablon.kisiyeOzelMi && students.length > 0 && (
              <View style={{ backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 10, gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#0f172a' }}>
                  Kişiye Özel Basılacak Öğrencileri Filtrele ({filteredStudents.length} / {students.length} öğrenci)
                </Text>

                {availableGrades.length > 0 && (
                  <View style={{ gap: 4 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>Sınıf Seviyesi</Text>
                    <View style={styles.chipRow}>
                      <TouchableOpacity
                        style={[styles.chip, filterGrade === 'ALL' && styles.chipActive]}
                        onPress={() => {
                          setFilterGrade('ALL');
                          setFilterClass('ALL');
                        }}
                      >
                        <Text style={[styles.chipText, filterGrade === 'ALL' && styles.chipTextActive]}>Tümü</Text>
                      </TouchableOpacity>
                      {availableGrades.map((g) => (
                        <TouchableOpacity
                          key={g}
                          style={[styles.chip, filterGrade === g && styles.chipActive]}
                          onPress={() => {
                            setFilterGrade(g);
                            setFilterClass('ALL');
                          }}
                        >
                          <Text style={[styles.chipText, filterGrade === g && styles.chipTextActive]}>{g}. Sınıf</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                {availableClasses.length > 0 && (
                  <View style={{ gap: 4 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>Şube</Text>
                    <View style={styles.chipRow}>
                      <TouchableOpacity
                        style={[styles.chip, filterClass === 'ALL' && styles.chipActive]}
                        onPress={() => setFilterClass('ALL')}
                      >
                        <Text style={[styles.chipText, filterClass === 'ALL' && styles.chipTextActive]}>Tümü</Text>
                      </TouchableOpacity>
                      {availableClasses.map((c) => (
                        <TouchableOpacity
                          key={c}
                          style={[styles.chip, filterClass === c && styles.chipActive]}
                          onPress={() => setFilterClass(c)}
                        >
                          <Text style={[styles.chipText, filterClass === c && styles.chipTextActive]}>{c}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                <TextInput
                  style={styles.input}
                  value={studentFilterSearch}
                  onChangeText={setStudentFilterSearch}
                  placeholder="Öğrenci adı veya numara ile ara..."
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity onPress={() => setExcludedStudentKeys({})}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563eb' }}>Tümünü Seç</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      const next: Record<string, boolean> = {};
                      students.forEach((s, idx) => {
                        next[getStudentKey(s, idx)] = true;
                      });
                      setExcludedStudentKeys(next);
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#dc2626' }}>Tümünü Kaldır</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                  {students.map((s, idx) => {
                    const g = (s.sinif || '').trim();
                    const sb = (s.sube || '').trim();
                    const cls = `${g}${sb ? '-' + sb : ''}`;
                    if (filterGrade !== 'ALL' && g !== filterGrade) return null;
                    if (filterClass !== 'ALL' && cls !== filterClass) return null;
                    if (studentFilterSearch.trim()) {
                      const hay = `${s.numara} ${s.ad} ${s.soyad} ${cls}`.toLowerCase();
                      if (!hay.includes(studentFilterSearch.trim().toLowerCase())) return null;
                    }
                    const key = getStudentKey(s, idx);
                    const checked = !excludedStudentKeys[key];
                    return (
                      <TouchableOpacity
                        key={key}
                        onPress={() =>
                          setExcludedStudentKeys((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          paddingVertical: 4,
                          borderBottomWidth: 0.5,
                          borderBottomColor: '#e2e8f0',
                        }}
                      >
                        <Ionicons
                          name={checked ? 'checkbox' : 'square-outline'}
                          size={16}
                          color={checked ? '#2563eb' : '#94a3b8'}
                        />
                        <Text style={{ fontSize: 12, color: '#0f172a', flex: 1 }}>
                          {s.numara} — {s.ad} {s.soyad} {cls ? `(${cls})` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <ImageCropperModal
        visible={cropQueueIdx !== null && !!queuedImages[cropQueueIdx]}
        imageUri={cropQueueIdx !== null ? queuedImages[cropQueueIdx]?.base64Data || null : null}
        onClose={() => setCropQueueIdx(null)}
        onCropped={(cropped) => {
          if (cropQueueIdx === null) return;
          setQueuedImages((prev) =>
            prev.map((item, i) => (i === cropQueueIdx ? { ...item, base64Data: cropped } : item))
          );
          setCropQueueIdx(null);
        }}
      />
    </ScrollView>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1 }, hasDesignError && { backgroundColor: '#94a3b8' }]}
                onPress={handlePrintOrPdf}
                disabled={hasDesignError}
              >
                <Ionicons name="print-outline" size={18} color="#fff" />
                <Text style={styles.primaryBtnText}>Yazdır / PDF Oluştur</Text>
              </TouchableOpacity>
              {Platform.OS === 'web' && (
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1 }, hasDesignError && { opacity: 0.45 }]}
                  onPress={handleDownloadHtml}
                  disabled={hasDesignError}
                >
                  <Ionicons name="download-outline" size={18} color="#1e3a8a" />
                  <Text style={styles.secondaryBtnText}>HTML İndir</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {subMode === 'scan' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Optik Form Okut (Tekli / Toplu)</Text>
              <Text style={styles.infoText}>
                Aktif Şablon: <Text style={{ fontWeight: '800' }}>{sablon.ad}</Text> ({totalQuestions} soru)
              </Text>

              <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1 }]}
                  onPress={() => handlePickScanImages(false)}
                >
                  <Ionicons name="images-outline" size={18} color="#1e3a8a" />
                  <Text style={styles.secondaryBtnText}>Form Seç (Tekli / Toplu)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1 }]}
                  onPress={() => handlePickScanImages(true)}
                >
                  <Ionicons name="camera-outline" size={18} color="#1e3a8a" />
                  <Text style={styles.secondaryBtnText}>Kameradan Çek</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1 }]}
                  onPress={handlePickScanPdf}
                  disabled={pdfLoading}
                >
                  {pdfLoading ? (
                    <ActivityIndicator size="small" color="#1e3a8a" />
                  ) : (
                    <>
                      <Ionicons name="document-text-outline" size={18} color="#1e3a8a" />
                      <Text style={styles.secondaryBtnText}>PDF&apos;ten Okut</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              {queuedImages.length > 0 && (
                <View style={[styles.queueBox, { flexDirection: 'column', alignItems: 'stretch', gap: 6 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontWeight: '700', color: '#0f172a' }}>
                      Okunmaya Hazır: {queuedImages.length} form
                    </Text>
                    <TouchableOpacity onPress={() => setQueuedImages([])}>
                      <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>Temizle</Text>
                    </TouchableOpacity>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {queuedImages.map((qi, qIdx) => (
                      <TouchableOpacity
                        key={`${qi.fileName}_${qIdx}`}
                        onPress={() => setCropQueueIdx(qIdx)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          backgroundColor: '#fef3c7',
                          borderWidth: 1,
                          borderColor: '#f59e0b',
                          borderRadius: 6,
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                        }}
                      >
                        <Ionicons name="crop" size={13} color="#b45309" />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400e' }} numberOfLines={1}>
                          {qIdx + 1}. Kırp
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 10, paddingHorizontal: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Okuma Derinliği:</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {([
                    { d: 1, lbl: 'Normal' },
                    { d: 2, lbl: 'Hassas' },
                    { d: 3, lbl: 'Çok Derin' },
                  ] as const).map((opt) => (
                    <TouchableOpacity
                      key={opt.d}
                      onPress={() => setOkumaDerinligi(opt.d)}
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
                </View>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155' }}>
                  Numaraları QR&apos;dan Oku (Kişiye özel formlar için)
                </Text>
                <Switch value={readStudentFromQr} onValueChange={setReadStudentFromQr} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, paddingHorizontal: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155' }}>
                  Numaraya bakarak sistemden isim bul
                </Text>
                <Switch value={lookupStudentNameByNumber} onValueChange={setLookupStudentNameByNumber} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, paddingHorizontal: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155' }}>
                  Anahtar QR&apos;ın içinde (Mini Optik otomatik çöz)
                </Text>
                <Switch value={readKeyFromQr} onValueChange={setReadKeyFromQr} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, paddingHorizontal: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155' }}>
                  Kümülatif Okuma (Kamera ile sırayla ekle)
                </Text>
                <Switch value={cumulativeMode} onValueChange={setCumulativeMode} />
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: '#16a34a' }]}
                onPress={() => handleRunScan()}
                disabled={scanning}
              >
                {scanning ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <>
                    <Ionicons name="scan" size={18} color="#fff" />
                    <Text style={styles.primaryBtnText}>Formları Okut</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* Kayıtlı Teste Göre Değerlendirme Seçimi */}
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <Text style={styles.cardTitle}>Kayıtlı Test / Cevap Anahtarı Seç (Opsiyonel)</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: '#eff6ff',
                      borderWidth: 1,
                      borderColor: '#93c5fd',
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 6,
                    }}
                    disabled={mgKeyLoading}
                    onPress={async () => {
                      try {
                        const res = await DocumentPicker.getDocumentAsync({
                          type: ['*/*'],
                          copyToCacheDirectory: true,
                        });
                        if (res.canceled || !res.assets?.length) return;
                        const asset = res.assets[0];
                        setMgKeyLoading(true);
                        let parsed: SavedTestItem;
                        const isTxt = (asset.name || '').toLowerCase().endsWith('.txt') || asset.mimeType === 'text/plain';
                        if (isTxt) {
                          let rawText = '';
                          if (Platform.OS === 'web') {
                            if ((asset as any).file && typeof (asset as any).file.text === 'function') {
                              rawText = await (asset as any).file.text();
                            } else {
                              rawText = await (await fetch(asset.uri)).text();
                            }
                          } else {
                            rawText = await FileSystem.readAsStringAsync(asset.uri, { encoding: 'utf8' as any });
                          }
                          const map: Record<string, string> = {};
                          const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                          for (const line of rawLines) {
                            const eqIdx = line.indexOf('=');
                            if (eqIdx > 0) {
                              map[line.slice(0, eqIdx).trim().toUpperCase()] = line.slice(eqIdx + 1).trim();
                            }
                          }
                          const cleanKey = (s?: string) => (s || '').toUpperCase().replace(/[^A-E ]/g, '');
                          const fallbackLine = cleanKey(rawLines[0]);
                          const keyA = cleanKey(map['A']) || fallbackLine;
                          const keyB = cleanKey(map['B']);
                          const keyC = cleanKey(map['C']);
                          const keyD = cleanKey(map['D']);
                          if (!keyA) {
                            throw new Error('TXT dosyasında geçerli cevap anahtarı (A=...) bulunamadı.');
                          }
                          const testAdi = map['TEST_ADI'] || (asset.name || 'Harici Test').replace(/\.txt$/i, '');
                          const soruSayisi = parseInt(map['SORU_SAYISI'] || '', 10) || keyA.length;
                          const grupSayisi = parseInt(map['GRUP_SAYISI'] || '', 10) || (keyD ? 4 : keyC ? 3 : keyB ? 2 : 1);
                          parsed = {
                            id: -997,
                            kullaniciId: 0,
                            testAdi,
                            dersAdi: map['DERS_ADI'] || '',
                            soruSayisi,
                            grupSayisi,
                            cevapAnahtariA: keyA,
                            cevapAnahtariB: keyB,
                            cevapAnahtariC: keyC,
                            cevapAnahtariD: keyD,
                            olusturmaTarihi: new Date().toISOString(),
                          };
                        } else {
                          parsed = await parseTestFromMgFile(asset, mgKeyPassword);
                        }
                        setSavedTests((prev) => [parsed, ...prev.filter((x) => x.id !== parsed.id)]);
                        setSelectedSavedTestId(parsed.id);
                        Alert.alert(
                          'Anahtar Yüklendi',
                          `${parsed.testAdi} (${parsed.soruSayisi} soru) ve konu/kazanım bilgileri değerlendirme için seçildi.`
                        );
                      } catch (e: any) {
                        Alert.alert('Dosya Okuma Hatası', e?.message || 'Dosya okunamadı.');
                      } finally {
                        setMgKeyLoading(false);
                      }
                    }}
                  >
                    <Ionicons name="folder-open-outline" size={14} color="#1d4ed8" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#1d4ed8' }}>
                      {mgKeyLoading ? 'Okunuyor...' : 'Dosyadan Anahtar Al'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: manualKeyOpen ? '#1e3a8a' : '#f0fdf4',
                      borderWidth: 1,
                      borderColor: manualKeyOpen ? '#1e3a8a' : '#86efac',
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 6,
                    }}
                    onPress={() => setManualKeyOpen((v) => !v)}
                  >
                    <Ionicons name="create-outline" size={14} color={manualKeyOpen ? '#fff' : '#15803d'} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: manualKeyOpen ? '#fff' : '#15803d' }}>
                      Anahtarı Manuel Gir
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => getSavedTests(user?.id || 0).then(setSavedTests).catch(() => {})}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#2563eb' }}>Yenile</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <TextInput
                style={[styles.input, { marginTop: 6, marginBottom: 4, paddingVertical: 6, fontSize: 12 }]}
                placeholder="Dosya şifreliyse şifreyi buraya yazıp dosya seçin (opsiyonel)"
                value={mgKeyPassword}
                onChangeText={setMgKeyPassword}
              />
              {manualKeyOpen && (
                <View style={{ backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 10, marginVertical: 6, gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f172a' }}>
                    Kaç Kitapçık? (Boşluk ve geçersiz karakterler otomatik temizlenir)
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {([1, 2, 3, 4] as const).map((cnt) => (
                      <TouchableOpacity
                        key={cnt}
                        style={[styles.chip, manualGrupCount === cnt && styles.chipActive]}
                        onPress={() => setManualGrupCount(cnt)}
                      >
                        <Text style={[styles.chipText, manualGrupCount === cnt && styles.chipTextActive]}>
                          {cnt} Kitapçık ({['A', 'B', 'C', 'D'].slice(0, cnt).join('-')})
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  {(['A', 'B', 'C', 'D'] as const).slice(0, manualGrupCount).map((kit) => {
                    const cleanLen = sanitizeAnswerKey(manualKeys[kit]).length;
                    return (
                      <View key={kit} style={{ gap: 2 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>
                          {kit} Kitapçığı Cevap Anahtarı ({cleanLen} geçerli soru)
                        </Text>
                        <TextInput
                          style={[styles.input, { paddingVertical: 6, fontSize: 12, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined }]}
                          placeholder={`Örn: ABCDE... (${kit} kitapçığı)`}
                          autoCapitalize="characters"
                          value={manualKeys[kit]}
                          onChangeText={(txt) => setManualKeys((prev) => ({ ...prev, [kit]: txt }))}
                        />
                      </View>
                    );
                  })}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: '#15803d', paddingVertical: 8 }]}
                    onPress={() => applyManualAnswerKey(false)}
                  >
                    <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                    <Text style={styles.primaryBtnText}>Temizle ve Anahtarı Uygula</Text>
                  </TouchableOpacity>
                </View>
              )}
              {savedTests.length === 0 ? (
                <Text style={{ fontSize: 12, color: '#64748b' }}>
                  Henüz kayıtlı test yok. Sepet & Test sekmesinden test oluşturabilir veya yukarıdan banka dosyası seçebilirsiniz.
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setTestDropdownOpen(true)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: '#f8fafc',
                      borderWidth: 1.5,
                      borderColor: '#94a3b8',
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#0f172a' }} numberOfLines={1}>
                        {(() => {
                          const sel = savedTests.find((t) => t.id === selectedSavedTestId);
                          if (!sel) return 'Sadece Oku (Anahtarsız)';
                          return `${sel.testAdi} (${sel.soruSayisi} Soru${sel.grupSayisi > 1 ? ` • ${sel.grupSayisi} Kit.` : ''})`;
                        })()}
                      </Text>
                    </View>
                    <Ionicons name="chevron-down" size={18} color="#334155" />
                  </TouchableOpacity>

                  <Modal
                    visible={testDropdownOpen}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setTestDropdownOpen(false)}
                  >
                    <TouchableOpacity
                      activeOpacity={1}
                      onPress={() => setTestDropdownOpen(false)}
                      style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'center', padding: 18 }}
                    >
                      <TouchableOpacity
                        activeOpacity={1}
                        style={{
                          backgroundColor: '#fff',
                          borderRadius: 14,
                          padding: 14,
                          maxWidth: 520,
                          width: '100%',
                          maxHeight: '75%',
                          alignSelf: 'center',
                          gap: 8,
                        }}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' }}>
                          <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>
                            Değerlendirilecek Testi Seçin
                          </Text>
                          <TouchableOpacity onPress={() => setTestDropdownOpen(false)}>
                            <Ionicons name="close" size={22} color="#475569" />
                          </TouchableOpacity>
                        </View>
                        <ScrollView style={{ maxHeight: 360 }}>
                          <TouchableOpacity
                            onPress={() => {
                              setSelectedSavedTestId(null);
                              setTestDropdownOpen(false);
                            }}
                            style={{
                              paddingVertical: 10,
                              paddingHorizontal: 10,
                              borderRadius: 8,
                              backgroundColor: selectedSavedTestId === null ? '#eff6ff' : 'transparent',
                              borderWidth: selectedSavedTestId === null ? 1 : 0,
                              borderColor: '#93c5fd',
                              marginBottom: 4,
                            }}
                          >
                            <Text style={{ fontSize: 13.5, fontWeight: '700', color: selectedSavedTestId === null ? '#1e40af' : '#0f172a' }}>
                              Sadece Oku (Anahtarsız)
                            </Text>
                          </TouchableOpacity>
                          {savedTests.map((t) => {
                            const active = selectedSavedTestId === t.id;
                            return (
                              <TouchableOpacity
                                key={t.id}
                                onPress={() => {
                                  setSelectedSavedTestId(t.id);
                                  setTestDropdownOpen(false);
                                }}
                                style={{
                                  paddingVertical: 10,
                                  paddingHorizontal: 10,
                                  borderRadius: 8,
                                  backgroundColor: active ? '#eff6ff' : 'transparent',
                                  borderWidth: active ? 1 : 0,
                                  borderColor: '#93c5fd',
                                  marginBottom: 4,
                                }}
                              >
                                <Text style={{ fontSize: 13.5, fontWeight: '700', color: active ? '#1e40af' : '#0f172a' }}>
                                  {t.testAdi}
                                </Text>
                                <Text style={{ fontSize: 11.5, color: '#64748b', marginTop: 1 }}>
                                  {t.soruSayisi} Soru{t.grupSayisi > 1 ? ` • ${t.grupSayisi} Kitapçık` : ''}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </ScrollView>
                      </TouchableOpacity>
                    </TouchableOpacity>
                  </Modal>
                </View>
              )}
            </View>

            {scanResponse && (
              <>
                <View style={styles.card}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Text style={styles.cardTitle}>
                      Okuma Sonuçları ({scanResponse.results.length} Form)
                    </Text>
                    <TouchableOpacity onPress={() => { setScanResponse(null); setLastScannedImages([]); }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#dc2626' }}>Listeyi Temizle</Text>
                    </TouchableOpacity>
                  </View>
                  {lastScannedImages.length > 0 && (
                    <View
                      style={{
                        backgroundColor: '#f8fafc',
                        borderWidth: 1,
                        borderColor: '#cbd5e1',
                        borderRadius: 10,
                        padding: 10,
                        marginBottom: 8,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>
                          Hassasiyet &amp; Tekrar Okuma:
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          {([
                            { d: 1, lbl: 'Normal' },
                            { d: 2, lbl: 'Hassas' },
                            { d: 3, lbl: 'Çok Derin' },
                          ] as const).map((opt) => (
                            <TouchableOpacity
                              key={opt.d}
                              onPress={() => setOkumaDerinligi(opt.d)}
                              style={{
                                paddingHorizontal: 9,
                                paddingVertical: 4,
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: okumaDerinligi === opt.d ? '#1e3a8a' : '#cbd5e1',
                                backgroundColor: okumaDerinligi === opt.d ? '#1e3a8a' : '#fff',
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: okumaDerinligi === opt.d ? '#fff' : '#334155' }}>
                                {opt.lbl}
                              </Text>
                            </TouchableOpacity>
                          ))}
                          <TouchableOpacity
                            onPress={() => handleRunScan(lastScannedImages, true)}
                            disabled={scanning}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              backgroundColor: '#16a34a',
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 7,
                            }}
                          >
                            {scanning ? (
                              <ActivityIndicator size="small" color="#fff" />
                            ) : (
                              <>
                                <Ionicons name="refresh" size={14} color="#fff" />
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#fff' }}>
                                  Çekili Resimleri Tekrar Okut
                                </Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  )}
                  {scanResponse.results.map((r, i) => (
                    <View key={i} style={styles.resultRow}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.resultTitle}>
                          {r.numara || 'No Yok'} — {r.ad} {r.soyad} {r.kitapcik ? `(Kitapçık: ${r.kitapcik})` : ''}
                        </Text>
                        <Text style={styles.resultMeta}>
                          {r.dosyaAdi} • Eğim: {r.tahminiEgimDerece}°
                          {r.tersCevrildi ? ' • Ters çevrildi' : ''}
                        </Text>
                        <Text style={styles.resultAns} numberOfLines={2}>
                          Cevaplar: {r.tumCevaplar}
                        </Text>
                        {r.uyarilar.length > 0 && (
                          <Text style={{ fontSize: 11, color: '#b45309' }}>
                            Uyarı: {r.uyarilar.join(' ')}
                          </Text>
                        )}
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        {lastScannedImages[i] && (
                          <TouchableOpacity
                            style={[styles.previewBtn, { backgroundColor: '#fef3c7', borderColor: '#f59e0b' }]}
                            onPress={() => setCropLastIdx(i)}
                          >
                            <Ionicons name="crop" size={16} color="#b45309" />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#92400e' }}>Kırp</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={[styles.previewBtn, { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' }]}
                          onPress={() => {
                            setEditingResultIdx(i);
                            setEditNumara(r.numara || '');
                            setEditAd(r.ad || '');
                            setEditSoyad(r.soyad || '');
                            setEditSinif(r.sinif || '');
                            setEditKitapcik(r.kitapcik || 'A');
                            setEditCevaplar(r.tumCevaplar || '');
                          }}
                        >
                          <Ionicons name="create-outline" size={16} color="#1d4ed8" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#1d4ed8' }}>Düzenle</Text>
                        </TouchableOpacity>
                        {r.onizlemeDataUrl && (
                          <TouchableOpacity
                            style={styles.previewBtn}
                            onPress={() => {
                              setPreviewZoom(1);
                              setPreviewResult(r);
                            }}
                          >
                            <Ionicons name="eye-outline" size={18} color="#2563eb" />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563eb' }}>
                              Gör
                            </Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={[styles.previewBtn, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}
                          onPress={() => handleDeleteScanResult(i)}
                        >
                          <Ionicons name="trash-outline" size={18} color="#dc2626" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#dc2626' }}>
                            Sil
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>

                {(() => {
                  const selectedTest = savedTests.find((t) => t.id === selectedSavedTestId) || null;
                  if (!selectedTest || scanResponse.results.length === 0) return null;

                  const evalDetails = scanResponse.results.map((r, idx) => {
                    const kit = (r.kitapcik || 'A').trim().toUpperCase().slice(0, 1);
                    const keyStr =
                      (kit === 'B' && selectedTest.cevapAnahtariB) ||
                      (kit === 'C' && selectedTest.cevapAnahtariC) ||
                      (kit === 'D' && selectedTest.cevapAnahtariD) ||
                      selectedTest.cevapAnahtariA ||
                      '';
                    const ans = (r.tumCevaplar || '').toUpperCase();
                    const total = Math.min(selectedTest.soruSayisi || keyStr.length, keyStr.length);
                    let dogru = 0;
                    let yanlis = 0;
                    let bos = 0;
                    const wrongKonular: string[] = [];
                    const wrongKazanimlar: string[] = [];
                    const dogruSorular: string[] = [];
                    const yanlisSorular: string[] = [];
                    const bosSorular: string[] = [];
                    const qItems: { soruNo: number; verilen: string; dogruSik: string; durum: 'D' | 'Y' | 'B' }[] = [];
                    const perQuestionCols: Record<string, string> = {};

                    for (let q = 0; q < total; q++) {
                      const expected = keyStr[q] || ' ';
                      const given = ans[q] || ' ';
                      const qNo = q + 1;
                      if (!given || given === ' ' || given === '-') {
                        bos++;
                        bosSorular.push(`${qNo}(${expected})`);
                        qItems.push({ soruNo: qNo, verilen: '', dogruSik: expected, durum: 'B' });
                        perQuestionCols[`S${qNo}`] = `BOS (${expected})`;
                      } else if (given === expected) {
                        dogru++;
                        dogruSorular.push(String(qNo));
                        qItems.push({ soruNo: qNo, verilen: given, dogruSik: expected, durum: 'D' });
                        perQuestionCols[`S${qNo}`] = `D (${given})`;
                      } else {
                        yanlis++;
                        yanlisSorular.push(`${qNo}(${given}->${expected})`);
                        qItems.push({ soruNo: qNo, verilen: given, dogruSik: expected, durum: 'Y' });
                        perQuestionCols[`S${qNo}`] = `Y (${given}->${expected})`;
                        const det = selectedTest.soruDetaylari?.[q];
                        if (det) {
                          if (det.konuAdi) wrongKonular.push(`${qNo}.${det.konuAdi}`);
                          if (det.kazanimAdi) wrongKazanimlar.push(`${qNo}.${det.kazanimAdi}`);
                        }
                      }
                    }
                    const net = Number((dogru - yanlis / 4).toFixed(2));
                    const excelRow: Record<string, any> = {
                      Sira: idx + 1,
                      Numara: r.numara || '',
                      Ad: r.ad || '',
                      Soyad: r.soyad || '',
                      Sinif: r.sinif || '',
                      Kitapcik: kit,
                      Dogru: dogru,
                      Yanlis: yanlis,
                      Bos: bos,
                      Net: net,
                      Dogru_Sorular: dogruSorular.join(', '),
                      Yanlis_Sorular: yanlisSorular.join(', '),
                      Bos_Sorular: bosSorular.join(', '),
                      ...(selectedTest.soruDetaylari?.length
                        ? {
                            YanlisKonular: wrongKonular.join(' | '),
                            YanlisKazanimlar: wrongKazanimlar.join(' | '),
                          }
                        : {}),
                      ...perQuestionCols,
                      Dosya: r.dosyaAdi,
                    };
                    return { excelRow, qItems };
                  });

                  const evalRows = evalDetails.map((d) => d.excelRow);

                  const handleExportAnswerKeyOnly = async () => {
                    const keyA = selectedTest.cevapAnahtariA || '';
                    const lines = [
                      `${selectedTest.testAdi} - CEVAP ANAHTARI`,
                      '--------------------------------------------------',
                      ...Array.from({ length: keyA.length }, (_, q) => `${q + 1}. ${keyA[q]}`),
                    ];
                    const content = lines.join('\r\n');
                    const safeTitle = selectedTest.testAdi.replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ_-]/g, '_');
                    const fileName = `${safeTitle}_Cevap_Anahtari.txt`;
                    if (Platform.OS === 'web' && typeof document !== 'undefined') {
                      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = fileName;
                      a.click();
                      URL.revokeObjectURL(url);
                    } else {
                      const uri = `${FileSystem.documentDirectory}${fileName}`;
                      await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
                      if (await Sharing.isAvailableAsync()) {
                        await Sharing.shareAsync(uri, { mimeType: 'text/plain', dialogTitle: 'Cevap Anahtarı' });
                      }
                    }
                  };

                  const handleExportExcel = () => {
                    confirmAction(
                      'Sonuçları Onayla ve Excel İndir',
                      `${selectedTest.testAdi} sınavı için ${evalRows.length} öğrencinin soru bazlı Doğru/Yanlış detaylı değerlendirme sonucu Excel (.xlsx) olarak indirilsin mi?`,
                      async () => {
                        const ws = XLSX.utils.json_to_sheet(evalRows);
                        const wb = XLSX.utils.book_new();
                        XLSX.utils.book_append_sheet(wb, ws, 'Sonuclar');

                        // 2. Sayfa: Cevap Anahtarı ve Soru Bazlı Başarı Analizi
                        const keyA = selectedTest.cevapAnahtariA || '';
                        const analysisRows = Array.from({ length: keyA.length }, (_, q) => {
                          let dCount = 0;
                          let yCount = 0;
                          let bCount = 0;
                          for (const ed of evalDetails) {
                            const qi = ed.qItems[q];
                            if (!qi) continue;
                            if (qi.durum === 'D') dCount++;
                            else if (qi.durum === 'Y') yCount++;
                            else bCount++;
                          }
                          const nStu = Math.max(1, evalDetails.length);
                          return {
                            Soru_No: q + 1,
                            Dogru_Cevap_A: keyA[q] || '',
                            Dogru_Cevap_B: selectedTest.cevapAnahtariB?.[q] || '',
                            Dogru_Sayisi: dCount,
                            Yanlis_Sayisi: yCount,
                            Bos_Sayisi: bCount,
                            Basari_Yuzde: Number(((dCount / nStu) * 100).toFixed(1)),
                          };
                        });
                        if (analysisRows.length > 0) {
                          const wsKey = XLSX.utils.json_to_sheet(analysisRows);
                          XLSX.utils.book_append_sheet(wb, wsKey, 'Cevap_Anahtari_Analiz');
                        }

                        const safeTitle = selectedTest.testAdi.replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ_-]/g, '_');
                        const fileName = `${safeTitle}_Sonuclar.xlsx`;
                        if (Platform.OS === 'web' && typeof document !== 'undefined') {
                          XLSX.writeFile(wb, fileName);
                        } else {
                          const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
                          const uri = `${FileSystem.documentDirectory}${fileName}`;
                          await FileSystem.writeAsStringAsync(uri, b64, { encoding: FileSystem.EncodingType.Base64 });
                          if (await Sharing.isAvailableAsync()) {
                            await Sharing.shareAsync(uri, {
                              mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                              dialogTitle: 'Sınav Sonuçları Excel',
                            });
                          }
                        }
                      }
                    );
                  };

                  return (
                    <View style={[styles.card, { borderColor: '#86efac', backgroundColor: '#f0fdf4' }]}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <Text style={[styles.cardTitle, { color: '#166534', marginBottom: 0 }]}>
                          Değerlendirme Özeti: {selectedTest.testAdi}
                        </Text>
                        <TouchableOpacity
                          onPress={handleExportAnswerKeyOnly}
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#faf5ff', borderWidth: 1, borderColor: '#d8b4fe', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}
                        >
                          <Ionicons name="key-outline" size={14} color="#6d28d9" />
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#6d28d9' }}>Sadece Cevap Anahtarı (.txt)</Text>
                        </TouchableOpacity>
                      </View>
                      {evalDetails.map(({ excelRow: row, qItems }) => (
                        <View key={row.Sira} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#bbf7d0', gap: 6 }}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0f172a' }}>
                              {row.Sira}. {row.Numara || '-'} {row.Ad} {row.Soyad} ({row.Kitapcik})
                            </Text>
                            <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#15803d' }}>
                              D: {row.Dogru} • Y: {row.Yanlis} • B: {row.Bos} • Net: {row.Net}
                            </Text>
                          </View>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                            {qItems.map((qi) => {
                              const bg = qi.durum === 'D' ? '#dcfce7' : qi.durum === 'Y' ? '#fee2e2' : '#f1f5f9';
                              const br = qi.durum === 'D' ? '#4ade80' : qi.durum === 'Y' ? '#f87171' : '#cbd5e1';
                              const cl = qi.durum === 'D' ? '#15803d' : qi.durum === 'Y' ? '#b91c1c' : '#475569';
                              const txt =
                                qi.durum === 'D'
                                  ? `${qi.soruNo}:${qi.verilen}✓`
                                  : qi.durum === 'Y'
                                  ? `${qi.soruNo}:${qi.verilen}✗(${qi.dogruSik})`
                                  : `${qi.soruNo}:—(${qi.dogruSik})`;
                              return (
                                <View
                                  key={qi.soruNo}
                                  style={{ backgroundColor: bg, borderWidth: 1, borderColor: br, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}
                                >
                                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: cl }}>{txt}</Text>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                      ))}
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: '#15803d', marginTop: 10 }]}
                        onPress={handleExportExcel}
                      >
                        <Ionicons name="download-outline" size={18} color="#fff" />
                        <Text style={styles.primaryBtnText}>Sonuçları Onayla ve Excel İndir (.xlsx)</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })()}

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>TXT Çıktı Formatı ve İndirme</Text>
                  <View style={styles.chipRow}>
                    <TouchableOpacity
                      style={[styles.chip, txtFormat === 'delimited' && styles.chipActive]}
                      onPress={() => setTxtFormat('delimited')}
                    >
                      <Text
                        style={[styles.chipText, txtFormat === 'delimited' && styles.chipTextActive]}
                      >
                        Ayraçlı ({separator})
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.chip, txtFormat === 'fixed' && styles.chipActive]}
                      onPress={() => setTxtFormat('fixed')}
                    >
                      <Text style={[styles.chipText, txtFormat === 'fixed' && styles.chipTextActive]}>
                        Sabit Genişlikli (Klasik)
                      </Text>
                    </TouchableOpacity>
                    {txtFormat === 'delimited' && (
                      <TouchableOpacity
                        style={styles.chip}
                        onPress={() => setSeparator((s) => (s === ';' ? '|' : ';'))}
                      >
                        <Text style={styles.chipText}>Ayraç: {separator}</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <TextInput
                    style={styles.txtPreview}
                    multiline
                    editable={false}
                    value={activeTxtContent}
                  />

                  {bridgeSession && (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#0f766e', marginBottom: 8 }]}
                      onPress={handlePushResultsToBridge}
                      disabled={pushingBridge}
                    >
                      {pushingBridge ? (
                        <ActivityIndicator color="#fff" />
                      ) : (
                        <>
                          <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
                          <Text style={styles.primaryBtnText}>
                            Sonuçları Öğretmen Ajandasına Gönder ({scanResponse.results.length} Form)
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity style={styles.primaryBtn} onPress={handleExportTxt}>
                    <Ionicons name="document-text-outline" size={18} color="#fff" />
                    <Text style={styles.primaryBtnText}>TXT İndir / Paylaş</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </>
        )}
        <ImageCropperModal
        visible={cropQueueIdx !== null && !!queuedImages[cropQueueIdx]}
        imageUri={cropQueueIdx !== null ? queuedImages[cropQueueIdx]?.base64Data || null : null}
        onClose={() => setCropQueueIdx(null)}
        onCropped={(cropped) => {
          if (cropQueueIdx === null) return;
          setQueuedImages((prev) =>
            prev.map((item, i) => (i === cropQueueIdx ? { ...item, base64Data: cropped } : item))
          );
          setCropQueueIdx(null);
        }}
      />
    </ScrollView>

      {/* Okuma Sonucu Elle Düzenleme Modalı */}
      <Modal
        visible={editingResultIdx !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingResultIdx(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 460 }]}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Okuma Sonucunu Düzenle</Text>
              <TouchableOpacity onPress={() => setEditingResultIdx(null)}>
                <Ionicons name="close" size={22} color="#334155" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 420, marginTop: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Öğrenci No</Text>
              <TextInput style={styles.input} value={editNumara} onChangeText={setEditNumara} placeholder="Örn: 1422" />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Ad</Text>
                  <TextInput style={styles.input} value={editAd} onChangeText={setEditAd} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Soyad</Text>
                  <TextInput style={styles.input} value={editSoyad} onChangeText={setEditSoyad} />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Sınıf</Text>
                  <TextInput style={styles.input} value={editSinif} onChangeText={setEditSinif} placeholder="12D" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Kitapçık</Text>
                  <TextInput
                    style={styles.input}
                    value={editKitapcik}
                    onChangeText={(v) => setEditKitapcik(v.toUpperCase().slice(0, 1))}
                    autoCapitalize="characters"
                    placeholder="A"
                  />
                </View>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Okunan Cevaplar</Text>
              <TextInput
                style={[styles.input, { fontFamily: 'monospace' }]}
                value={editCevaplar}
                onChangeText={(v) => setEditCevaplar(v.toUpperCase())}
                autoCapitalize="characters"
              />
              <ImageCropperModal
        visible={cropQueueIdx !== null && !!queuedImages[cropQueueIdx]}
        imageUri={cropQueueIdx !== null ? queuedImages[cropQueueIdx]?.base64Data || null : null}
        onClose={() => setCropQueueIdx(null)}
        onCropped={(cropped) => {
          if (cropQueueIdx === null) return;
          setQueuedImages((prev) =>
            prev.map((item, i) => (i === cropQueueIdx ? { ...item, base64Data: cropped } : item))
          );
          setCropQueueIdx(null);
        }}
      />
    </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => setEditingResultIdx(null)}
              >
                <Text style={styles.secondaryBtnText}>İptal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
                onPress={() => {
                  if (editingResultIdx === null) return;
                  setScanResponse((prev) => {
                    if (!prev) return null;
                    const nextResults = prev.results.map((item, idx) =>
                      idx === editingResultIdx
                        ? {
                            ...item,
                            numara: editNumara.trim(),
                            ad: editAd.trim(),
                            soyad: editSoyad.trim(),
                            sinif: editSinif.trim(),
                            kitapcik: editKitapcik.trim() || 'A',
                            tumCevaplar: editCevaplar.trim(),
                          }
                        : item
                    );
                    const sep = separator || ';';
                    const delimitedTxt = nextResults
                      .map((r) => [r.numara, `${r.ad} ${r.soyad}`.trim(), r.sinif, r.kitapcik || 'A', r.tumCevaplar].join(sep))
                      .join('\n');
                    const fixedTxt = nextResults
                      .map(
                        (r) =>
                          (r.numara || '').padEnd(10, ' ').slice(0, 10) +
                          `${r.ad} ${r.soyad}`.trim().padEnd(30, ' ').slice(0, 30) +
                          (r.sinif || '').padEnd(6, ' ').slice(0, 6) +
                          (r.kitapcik || 'A').padEnd(1, ' ').slice(0, 1) +
                          (r.tumCevaplar || '')
                      )
                      .join('\n');
                    return { results: nextResults, delimitedTxt, fixedTxt };
                  });
                  setEditingResultIdx(null);
                }}
              >
                <Text style={styles.primaryBtnText}>Kaydet</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!previewResult}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewResult(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxWidth: 820, maxHeight: '92%' }]}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{previewResult?.dosyaAdi}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TouchableOpacity
                  style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1' }}
                  onPress={() => setPreviewZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                >
                  <Text style={{ fontWeight: '800', color: '#0f172a' }}>-</Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155', minWidth: 42, textAlign: 'center' }}>
                  {Math.round(previewZoom * 100)}%
                </Text>
                <TouchableOpacity
                  style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1' }}
                  onPress={() => setPreviewZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                >
                  <Text style={{ fontWeight: '800', color: '#0f172a' }}>+</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe' }}
                  onPress={() => setPreviewZoom(1)}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#1d4ed8' }}>Sıfırla</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setPreviewResult(null)}>
                  <Ionicons name="close" size={24} color="#334155" />
                </TouchableOpacity>
              </View>
            </View>
            {previewResult?.onizlemeDataUrl && (
              <ScrollView style={{ maxHeight: 520, marginTop: 8, backgroundColor: '#f8fafc', borderRadius: 10 }} contentContainerStyle={{ alignItems: 'center' }}>
                <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ alignItems: 'center', justifyContent: 'center' }}>
                  <Image
                    source={{ uri: previewResult.onizlemeDataUrl }}
                    style={{ width: 520 * previewZoom, height: 700 * previewZoom, borderRadius: 8 }}
                    resizeMode="contain"
                  />
                </ScrollView>
              </ScrollView>
            )}
            <Text style={{ fontSize: 11, color: '#475569', marginTop: 8 }}>
              Mavi artılar: 4 köşe hizalama • Yeşil halkalar: Okunan baloncuklar • Turuncu: Çift işaretleme
            </Text>
          </View>
        </View>
      </Modal>

      <ImageCropperModal
        visible={cropQueueIdx !== null && !!queuedImages[cropQueueIdx]}
        imageUri={cropQueueIdx !== null ? queuedImages[cropQueueIdx]?.base64Data || null : null}
        onClose={() => setCropQueueIdx(null)}
        onCropped={(cropped) => {
          if (cropQueueIdx === null) return;
          setQueuedImages((prev) =>
            prev.map((item, i) => (i === cropQueueIdx ? { ...item, base64Data: cropped } : item))
          );
          setCropQueueIdx(null);
        }}
      />
      <ImageCropperModal
        visible={cropLastIdx !== null && !!lastScannedImages[cropLastIdx]}
        imageUri={cropLastIdx !== null ? lastScannedImages[cropLastIdx]?.base64Data || null : null}
        onClose={() => setCropLastIdx(null)}
        onCropped={(cropped) => {
          if (cropLastIdx === null) return;
          const nextLast = lastScannedImages.map((item, i) =>
            i === cropLastIdx ? { ...item, base64Data: cropped } : item
          );
          setLastScannedImages(nextLast);
          setQueuedImages((prev) =>
            prev.map((item, i) =>
              i === cropLastIdx && item.fileName === lastScannedImages[cropLastIdx]?.fileName
                ? { ...item, base64Data: cropped }
                : item
            )
          );
          setCropLastIdx(null);
          handleRunScan(nextLast, true);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f1f5f9' },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: '#e2e8f0',
    margin: 12,
    marginBottom: 4,
    padding: 4,
    borderRadius: 12,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 9,
  },
  segmentBtnActive: { backgroundColor: '#1e3a8a' },
  segmentText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  segmentTextActive: { color: '#fff' },
  content: { padding: 12, gap: 12, paddingBottom: 32, maxWidth: 820, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  label: { fontSize: 12, fontWeight: '700', color: '#475569' },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  chipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#fff' },
  twoColRow: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  fieldLabel: { fontSize: 14, fontWeight: '700', color: '#1e293b' },
  counterBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  counterBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  counterBtnText: { fontSize: 16, fontWeight: '800', color: '#1e293b' },
  counterVal: { fontSize: 12, fontWeight: '700', color: '#334155', minWidth: 50, textAlign: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  smallAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#2563eb',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  bolumRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563eb',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginTop: 4,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  secondaryBtnText: { color: '#1e3a8a', fontWeight: '700', fontSize: 13 },
  savedTplRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  savedTplTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  savedTplSub: { fontSize: 11, color: '#64748b' },
  infoText: { fontSize: 13, color: '#334155' },
  qrPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 12,
  },
  queueBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  resultTitle: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  resultMeta: { fontSize: 11, color: '#64748b' },
  resultAns: { fontSize: 12, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, color: '#1e3a8a' },
  previewBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#eff6ff',
  },
  txtPreview: {
    backgroundColor: '#0f172a',
    color: '#e2e8f0',
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
    fontSize: 12,
    borderRadius: 10,
    padding: 12,
    minHeight: 110,
    textAlignVertical: 'top',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    maxWidth: 620,
    width: '100%',
    alignSelf: 'center',
  },
});
