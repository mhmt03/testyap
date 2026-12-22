import React, { useEffect, useState } from 'react';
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
import * as ImagePicker from 'expo-image-picker';
import { exportWordFromServer, getSavedUser, saveSavedTest } from '../services/apiService';
import { exportPdfDocument } from '../services/pdfExportService';
import { renderMiniOptikPng } from '../services/miniOptikService';
import { getAppSettings } from '../services/settingsService';
import { ExportAyarlari, Soru } from '../types/models';

interface Props {
  visible: boolean;
  sorular: Soru[];
  defaultBaslik?: string;
  onClose: () => void;
}

export function ExportModal({ visible, sorular, defaultBaslik = 'SINAV', onClose }: Props) {
  const [exporting, setExporting] = useState(false);
  const [format, setFormat] = useState<'pdf' | 'word'>('pdf');
  const [sutunSayisi, setSutunSayisi] = useState<1 | 2 | 3>(2);
  const [baslik, setBaslik] = useState(defaultBaslik);
  const [altBilgi, setAltBilgi] = useState('');
  const [logoEklensin, setLogoEklensin] = useState(true);
  const [logoBase64, setLogoBase64] = useState<string | null>(null);
  const [logoKonumu, setLogoKonumu] = useState<'altBilgi' | 'ustBilgi' | 'herIkisi'>('herIkisi');
  const [soruBoslukSatir, setSoruBoslukSatir] = useState('0');
  const [grupSayisi, setGrupSayisi] = useState<1 | 2 | 3 | 4>(1);
  const [sorulariKaristir, setSorulariKaristir] = useState(false);
  const [otomatikSigdir, setOtomatikSigdir] = useState(false);
  const [sonunaOptikEkle, setSonunaOptikEkle] = useState(false);
  const [optikKonum, setOptikKonum] = useState<'devamina' | 'ayriSayfa'>('devamina');
  const [optikHerkesOkusun, setOptikHerkesOkusun] = useState(false);
  const [optikOgrenciNoEklensin, setOptikOgrenciNoEklensin] = useState(true);
  const [currentUsername, setCurrentUsername] = useState('');
  const [optikNoHane, setOptikNoHane] = useState('5');
  const [optikSoruSutun, setOptikSoruSutun] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [optikBalonCapMm, setOptikBalonCapMm] = useState('4.9');
  const [optikYatayBoslukMm, setOptikYatayBoslukMm] = useState('1.3');
  const [optikDuseyBoslukMm, setOptikDuseyBoslukMm] = useState('1.1');
  const [anahtarli, setAnahtarli] = useState(true);
  const [anahtarKonum, setAnahtarKonum] = useState<'yeniSayfa' | 'sonSayfaAlti'>('yeniSayfa');
  const [detayliCevapAnahtari, setDetayliCevapAnahtari] = useState(false);
  const [gosterOgrenciBilgi, setGosterOgrenciBilgi] = useState(true);
  const [resimBoyutu, setResimBoyutu] = useState<'optimize' | 'fit' | 'original' | 'fixed'>('optimize');
  const [resimSabitGenislikMm, setResimSabitGenislikMm] = useState('75');
  const [randomCountInput, setRandomCountInput] = useState('');
  const [selectedRandomSorular, setSelectedRandomSorular] = useState<Soru[] | null>(null);

  const activeSorular = selectedRandomSorular ?? sorular;

  useEffect(() => {
    if (!visible) return;
    setSelectedRandomSorular(null);
    setRandomCountInput(sorular.length > 0 ? String(sorular.length) : '');
    getAppSettings().then((s) => {
      if (s.defaultUstBilgi.trim()) setBaslik(s.defaultUstBilgi.trim());
      else setBaslik(defaultBaslik);
      setAltBilgi(s.defaultAltBilgi || '');
      setLogoBase64(s.defaultLogoBase64 || null);
      setLogoKonumu(s.defaultLogoKonumu || 'altBilgi');
    });
    getSavedUser().then((u) => {
      setCurrentUsername(u?.kullaniciAdi || '');
    });
    const qLen = Math.min(50, sorular.length || 20);
    setOptikSoruSutun(qLen > 36 ? 5 : qLen > 24 ? 4 : qLen > 12 ? 3 : 2);
  }, [visible, defaultBaslik, sorular]);

  const handlePickRandom = () => {
    if (sorular.length === 0) return;
    const count = parseInt(randomCountInput, 10);
    if (isNaN(count) || count < 1) {
      Alert.alert('Geçersiz Sayı', `Lütfen 1 ile ${sorular.length} arasında bir soru sayısı girin.`);
      return;
    }
    const clamped = Math.min(count, sorular.length);
    const copy = [...sorular];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    const picked = copy.slice(0, clamped);
    setSelectedRandomSorular(picked);
    const qLen = Math.min(50, picked.length || 20);
    setOptikSoruSutun(qLen > 36 ? 5 : qLen > 24 ? 4 : qLen > 12 ? 3 : 2);
  };

  const handleResetRandom = () => {
    setSelectedRandomSorular(null);
    setRandomCountInput(String(sorular.length));
    const qLen = Math.min(50, sorular.length || 20);
    setOptikSoruSutun(qLen > 36 ? 5 : qLen > 24 ? 4 : qLen > 12 ? 3 : 2);
  };

  const pickLogo = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.85,
      base64: true,
    });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    if (asset.base64) {
      setLogoBase64(`data:image/png;base64,${asset.base64}`);
    } else if (asset.uri) {
      setLogoBase64(asset.uri);
    }
  };

  const handleExport = async () => {
    if (activeSorular.length === 0) {
      Alert.alert('Soru Yok', 'Test oluşturmak için en az bir soru seçin.');
      return;
    }

    const currentUser = await getSavedUser();
    const creatorUser = (currentUser?.kullaniciAdi || currentUsername || '').trim();
    const satirVal = Math.max(0, Math.min(15, parseInt(soruBoslukSatir, 10) || 0));
    const noHaneVal = Math.max(2, Math.min(10, parseInt(optikNoHane, 10) || 5));
    const capVal = Math.max(2.0, Math.min(7.0, parseFloat(optikBalonCapMm) || 4.9));
    const yatayVal = Math.max(0.2, Math.min(5.0, parseFloat(optikYatayBoslukMm) || 1.3));
    const duseyVal = Math.max(0.2, Math.min(5.0, parseFloat(optikDuseyBoslukMm) || 1.1));
    const okumaAdresi =
      typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}/mgtest`
        : 'https://ogretmenajanda.runasp.net/mgtest';
    const ayarlar: ExportAyarlari = {
      format,
      sutunSayisi,
      baslik: baslik.trim() || 'SINAV',
      altBilgi: altBilgi.trim(),
      anahtarli,
      anahtarKonum,
      detayliCevapAnahtari,
      gosterOgrenciBilgi,
      gosterSayfaNo: true,
      gosterUstAltBilgi: true,
      grupSayisi,
      sorulariKaristir,
      otomatikSigdir,
      sonunaOptikEkle,
      optikKonum,
      optikHerkesOkusun,
      optikOgrenciNoEklensin,
      olusturanKullaniciAdi: creatorUser,
      optikNoHane: noHaneVal,
      optikSoruSutun,
      optikBalonCapMm: capVal,
      optikYatayBoslukMm: yatayVal,
      optikDuseyBoslukMm: duseyVal,
      soruBoslukSatir: satirVal,
      hizalama: 'left',
      resimBoyutu,
      resimSabitGenislikMm: Math.max(20, Math.min(180, parseInt(resimSabitGenislikMm, 10) || 75)),
      logoBase64: logoEklensin ? logoBase64 : null,
      logoKonumu,
    };

    setExporting(true);
    try {
      let groupKeys: Record<string, string> = {};
      if (format === 'pdf') {
        groupKeys = await exportPdfDocument(activeSorular, ayarlar);
      } else {
        const letters = ['A', 'B', 'C', 'D'];
        for (let g = 0; g < grupSayisi; g++) {
          const shuffled = (sorulariKaristir || grupSayisi > 1) ? [...activeSorular].sort(() => Math.random() - 0.5) : activeSorular;
          const keyFull = shuffled.map((s) => (s.dogruSik || ' ').toUpperCase()).join('');
          groupKeys[letters[g]] = keyFull;
          let miniPng: string | null = null;
          if (sonunaOptikEkle) {
            const rendered = await renderMiniOptikPng({
              kitapcik: letters[g],
              soruSayisi: shuffled.length,
              secenekSayisi: 5,
              ogrenciNoEklensin: optikOgrenciNoEklensin,
              noHane: noHaneVal,
              soruSutun: optikSoruSutun,
              balonCapMm: capVal,
              yatayBoslukMm: yatayVal,
              duseyBoslukMm: duseyVal,
              cevapAnahtari: shuffled.length <= 50 ? keyFull : '',
              baslik: ayarlar.baslik,
              herkesOkusun: optikHerkesOkusun,
              olusturanKullaniciAdi: creatorUser,
              okumaAdresi,
              logoBase64,
            });
            miniPng = rendered?.pngBase64 || null;
          }
          await exportWordFromServer(
            shuffled,
            { ...ayarlar, miniOptikPngBase64: miniPng },
            grupSayisi > 1 ? letters[g] : undefined
          );
        }
      }

      // Test temel bilgileri ve A/B/C/D cevap anahtarını sunucu veritabanına kaydet (tarih-saat ile çakışmasız)
      try {
        const now = new Date();
        const pad2 = (n: number) => String(n).padStart(2, '0');
        const ts = `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        const dersSet = Array.from(new Set(activeSorular.map((s) => s.dersAdi).filter(Boolean)));
        await saveSavedTest({
          kullaniciId: currentUser?.id || 0,
          testAdi: `${ayarlar.baslik} (${ts})`,
          dersAdi: dersSet.join(', ') || undefined,
          soruSayisi: activeSorular.length,
          grupSayisi,
          cevapAnahtariA: groupKeys.A || activeSorular.map((s) => (s.dogruSik || ' ').toUpperCase()).join(''),
          cevapAnahtariB: groupKeys.B,
          cevapAnahtariC: groupKeys.C,
          cevapAnahtariD: groupKeys.D,
        });
      } catch {}

      onClose();
    } catch (err: any) {
      Alert.alert('Dışa Aktarma Hatası', err?.message || 'Belge oluşturulamadı.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.title}>Test Oluştur ({activeSorular.length} Soru)</Text>
          <TouchableOpacity onPress={onClose}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>
        </View>

        <ScrollView style={{ flex: 1, padding: 16 }} contentContainerStyle={{ paddingBottom: 24 }}>
          <View style={{ backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 10, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E293B' }}>
                Rastgele Soru Seçimi (Mevcut: {sorular.length} Soru)
              </Text>
              {selectedRandomSorular && (
                <TouchableOpacity onPress={handleResetRandom}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563EB' }}>Tümünü Kullan</Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0, paddingVertical: 7 }]}
                value={randomCountInput}
                onChangeText={setRandomCountInput}
                keyboardType="numeric"
                placeholder={`Soru sayısı (1-${sorular.length})`}
              />
              <TouchableOpacity
                style={{ backgroundColor: '#4F46E5', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8 }}
                onPress={handlePickRandom}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>🎲 Rastgele Seç</Text>
              </TouchableOpacity>
            </View>
            {selectedRandomSorular && (
              <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700', marginTop: 5 }}>
                ✓ {sorular.length} sorudan rastgele {selectedRandomSorular.length} soru seçildi.
              </Text>
            )}
          </View>

          <Text style={styles.label}>Çıktı Formatı</Text>
          <View style={styles.rowGap}>
            <TouchableOpacity
              style={[styles.pill, format === 'pdf' && styles.pillActive]}
              onPress={() => setFormat('pdf')}
            >
              <Text style={[styles.pillText, format === 'pdf' && styles.pillTextActive]}>PDF Sınav Kağıdı</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.pill, format === 'word' && styles.pillActive]}
              onPress={() => setFormat('word')}
            >
              <Text style={[styles.pillText, format === 'word' && styles.pillTextActive]}>Word (.docx)</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Sütun Sayısı</Text>
          <View style={styles.rowGap}>
            {([1, 2, 3] as const).map((col) => (
              <TouchableOpacity
                key={col}
                style={[styles.pill, sutunSayisi === col && styles.pillActive]}
                onPress={() => setSutunSayisi(col)}
              >
                <Text style={[styles.pillText, sutunSayisi === col && styles.pillTextActive]}>{col} Sütun</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Sorular Arası Boşluk (Satır: 0–15)</Text>
          <TextInput
            style={styles.input}
            keyboardType="number-pad"
            value={soruBoslukSatir}
            onChangeText={setSoruBoslukSatir}
            placeholder="0"
          />

          <Text style={styles.label}>Kitapçık Grubu</Text>
          <View style={styles.rowGap}>
            {([1, 2, 3, 4] as const).map((g) => (
              <TouchableOpacity
                key={g}
                style={[styles.pill, grupSayisi === g && styles.pillActive]}
                onPress={() => setGrupSayisi(g)}
              >
                <Text style={[styles.pillText, grupSayisi === g && styles.pillTextActive]}>{g} Grup</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Soru Resmi Boyutu (Orantılı Yükseklik)</Text>
          <View style={styles.rowGap}>
            {([
              { val: 'optimize', label: 'Otomatik (Optimize)' },
              { val: 'fit', label: 'Sütun Genişliğine Yerleştir' },
              { val: 'fixed', label: 'Sabit Genişlik (mm)' },
              { val: 'original', label: 'Orijinal Boyut' },
            ] as const).map((opt) => (
              <TouchableOpacity
                key={opt.val}
                style={[styles.pill, resimBoyutu === opt.val && styles.pillActive]}
                onPress={() => setResimBoyutu(opt.val)}
              >
                <Text style={[styles.pillText, resimBoyutu === opt.val && styles.pillTextActive]}>
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {resimBoyutu === 'fixed' && (
            <View style={{ backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', borderRadius: 10, padding: 10, marginTop: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1e3a8a', marginBottom: 4 }}>
                Sabit Resim Genişliği (mm — yükseklik otomatik orantılanır)
              </Text>
              <TextInput
                style={[styles.input, { paddingVertical: 7, fontSize: 13 }]}
                keyboardType="number-pad"
                value={resimSabitGenislikMm}
                onChangeText={setResimSabitGenislikMm}
                placeholder="Örn: 75 (2 sütunda ~85mm sütun vardır)"
              />
            </View>
          )}

          <Text style={styles.label}>Üst Başlık</Text>
          <TextInput style={styles.input} value={baslik} onChangeText={setBaslik} placeholder="SINAV" />

          <Text style={styles.label}>Alt Bilgi (Opsiyonel)</Text>
          <TextInput
            style={styles.input}
            value={altBilgi}
            onChangeText={setAltBilgi}
            placeholder="Örn: Başarılar dileriz. Süre: 40 dk"
          />

          <View style={styles.switchRow}>
            <Text style={styles.label}>Logo Eklensin mi?</Text>
            <Switch value={logoEklensin} onValueChange={setLogoEklensin} />
          </View>

          {logoEklensin && (
            <>
              <View style={[styles.rowGap, { alignItems: 'center' }]}>
                <TouchableOpacity style={styles.logoBtn} onPress={pickLogo}>
                  <Ionicons name="image-outline" size={18} color="#2563eb" />
                  <Text style={styles.logoBtnText}>{logoBase64 ? 'Logoyu Değiştir' : 'Logo Seç'}</Text>
                </TouchableOpacity>
                {logoBase64 && (
                  <>
                    <Image source={{ uri: logoBase64 }} style={{ width: 64, height: 32, resizeMode: 'contain', opacity: 0.6 }} />
                    <TouchableOpacity onPress={() => setLogoBase64(null)}>
                      <Ionicons name="trash-outline" size={18} color="#dc2626" />
                    </TouchableOpacity>
                  </>
                )}
              </View>
              {logoBase64 && (
                <View style={{ marginTop: 6 }}>
                  <Text style={[styles.label, { fontSize: 12, marginBottom: 4 }]}>Logo Konumu (Soluk Filigran)</Text>
                  <View style={styles.rowGap}>
                    {(
                      [
                        { key: 'herIkisi', label: 'Üst + Alt Bilgi' },
                        { key: 'ustBilgi', label: 'Üst Başlık' },
                        { key: 'altBilgi', label: 'Alt Bilgi (Orta)' },
                      ] as const
                    ).map((opt) => (
                      <TouchableOpacity
                        key={opt.key}
                        style={[styles.pill, logoKonumu === opt.key && styles.pillActive]}
                        onPress={() => setLogoKonumu(opt.key)}
                      >
                        <Text style={[styles.pillText, logoKonumu === opt.key && styles.pillTextActive]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
            </>
          )}

          <View style={styles.switchRow}>
            <Text style={styles.label}>Soruların Yerlerini Karıştır</Text>
            <Switch value={sorulariKaristir} onValueChange={setSorulariKaristir} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.label}>Otomatik Sığacak Şekilde Yerleştir</Text>
            <Switch value={otomatikSigdir} onValueChange={setOtomatikSigdir} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.label}>Sonuna Mini Optik Form Ekle (Max 50 Soru)</Text>
            <Switch value={sonunaOptikEkle} onValueChange={setSonunaOptikEkle} />
          </View>
          {sonunaOptikEkle && (
            <View style={{ backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 10, gap: 8, marginBottom: 8 }}>
              {activeSorular.length > 50 && (
                <Text style={{ fontSize: 11, color: '#b45309', fontWeight: '700' }}>
                  Not: Sınavda {activeSorular.length} soru var; mini optik ilk 50 soru için oluşturulur.
                </Text>
              )}

              <View
                style={{
                  backgroundColor: optikHerkesOkusun ? '#ecfdf5' : '#eff6ff',
                  borderWidth: 1,
                  borderColor: optikHerkesOkusun ? '#6ee7b7' : '#bfdbfe',
                  borderRadius: 8,
                  padding: 10,
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: optikHerkesOkusun ? '#065f46' : '#1e3a8a', flex: 1, paddingRight: 8 }}>
                    Herkes okuma yapsın mı? (Öğrenci Öz-Değerlendirme)
                  </Text>
                  <Switch value={optikHerkesOkusun} onValueChange={setOptikHerkesOkusun} />
                </View>
                {optikHerkesOkusun ? (
                  <Text style={{ fontSize: 11, color: '#047857', lineHeight: 16 }}>
                    Açık: Öğrenciler giriş yapmadan kendi telefonlarıyla{' '}
                    <Text style={{ fontWeight: '800' }}>ogretmenajanda.runasp.net/mgtest</Text> adresindeki{' '}
                    <Text style={{ fontWeight: '800' }}>"QR Okut"</Text> butonundan kağıtlarını okutup Doğru/Yanlış detayını ve cevap anahtarını görebilir. Okuma adresi optik kağıdın sağına otomatik yazılır.
                  </Text>
                ) : (
                  <Text style={{ fontSize: 11, color: '#1e40af', lineHeight: 16 }}>
                    Kapalı (Sadece Oluşturan Öğretmen): QR kod içine{' '}
                    <Text style={{ fontWeight: '800' }}>
                      {currentUsername ? `"@${currentUsername}"` : 'kullanıcı adınız'}
                    </Text>{' '}
                    gömülür. Öğrenciler veya başka bir öğretmen bu testi okutamaz.
                  </Text>
                )}
              </View>

              {/* Öğrenci Numarası Alanı Eklensin mi? */}
              <View style={{ backgroundColor: '#ffffff', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#cbd5e1', gap: 4 }}>
                <View style={[styles.switchRow, { marginBottom: 0 }]}>
                  <Text style={[styles.label, { color: '#0f172a', flex: 1 }]}>
                    Öğrenci Numarası Alanı Eklensin mi?
                  </Text>
                  <Switch value={optikOgrenciNoEklensin} onValueChange={setOptikOgrenciNoEklensin} />
                </View>
                <Text style={{ fontSize: 10.5, color: '#64748b' }}>
                  {optikOgrenciNoEklensin
                    ? 'Açık: Öğrenci numarası kodlama kutucukları optik formun solunda yer alır.'
                    : 'Kapalı (Öz Değerlendirme): Öğrenci numarası alanı eklenmez; yalnızca kendi okumanızı yapabilirsiniz.'}
                </Text>
              </View>

              {activeSorular.length > 50 && (
                <View style={{ backgroundColor: '#eff6ff', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#93c5fd' }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#1e40af' }}>
                    ℹ️ {activeSorular.length} soru seçildi (50+). Mini optik yerine QR koordinatlı Tam Sayfa A4 Optik oluşturulacaktır; kamera ile okuturken elle, Excel/TXT veya veritabanından cevap anahtarı seçebilirsiniz.
                  </Text>
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                {optikOgrenciNoEklensin && (
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Öğrenci No Hane</Text>
                    <TextInput
                      style={[styles.input, { paddingVertical: 6, fontSize: 12 }]}
                      keyboardType="number-pad"
                      value={optikNoHane}
                      onChangeText={setOptikNoHane}
                      placeholder="5"
                    />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Balon Çapı (mm)</Text>
                  <TextInput
                    style={[styles.input, { paddingVertical: 6, fontSize: 12 }]}
                    keyboardType="decimal-pad"
                    value={optikBalonCapMm}
                    onChangeText={setOptikBalonCapMm}
                    placeholder="3.8"
                  />
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Yatay Boşluk (mm)</Text>
                  <TextInput
                    style={[styles.input, { paddingVertical: 6, fontSize: 12 }]}
                    keyboardType="decimal-pad"
                    value={optikYatayBoslukMm}
                    onChangeText={setOptikYatayBoslukMm}
                    placeholder="1.0"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155', marginBottom: 4 }}>Düşey Boşluk (mm)</Text>
                  <TextInput
                    style={[styles.input, { paddingVertical: 6, fontSize: 12 }]}
                    keyboardType="decimal-pad"
                    value={optikDuseyBoslukMm}
                    onChangeText={setOptikDuseyBoslukMm}
                    placeholder="0.8"
                  />
                </View>
              </View>
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>Optik Form Nereye Eklensin?</Text>
              <View style={styles.rowGap}>
                <TouchableOpacity
                  style={[styles.pill, optikKonum === 'devamina' && styles.pillActive]}
                  onPress={() => setOptikKonum('devamina')}
                >
                  <Text style={[styles.pillText, optikKonum === 'devamina' && styles.pillTextActive]}>
                    Son Sayfanın Devamına
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pill, optikKonum === 'ayriSayfa' && styles.pillActive]}
                  onPress={() => setOptikKonum('ayriSayfa')}
                >
                  <Text style={[styles.pillText, optikKonum === 'ayriSayfa' && styles.pillTextActive]}>
                    Ayrı Bir Sayfaya
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>Sorular Kaç Sütun Olsun? (Çok sütun = daha alçak form)</Text>
              <View style={styles.rowGap}>
                {([1, 2, 3, 4] as const).map((cnt) => (
                  <TouchableOpacity
                    key={cnt}
                    style={[styles.pill, optikSoruSutun === cnt && styles.pillActive]}
                    onPress={() => setOptikSoruSutun(cnt)}
                  >
                    <Text style={[styles.pillText, optikSoruSutun === cnt && styles.pillTextActive]}>
                      {cnt} Sütun
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          <View style={styles.switchRow}>
            <Text style={styles.label}>Öğrenci Bilgi Kutusu</Text>
            <Switch value={gosterOgrenciBilgi} onValueChange={setGosterOgrenciBilgi} />
          </View>
          <View style={styles.switchRow}>
            <Text style={styles.label}>Cevap Anahtarı Ekle</Text>
            <Switch value={anahtarli} onValueChange={setAnahtarli} />
          </View>

          {anahtarli && (
            <>
              <Text style={styles.label}>Cevap Anahtarı Konumu</Text>
              <View style={styles.rowGap}>
                <TouchableOpacity
                  style={[styles.pill, anahtarKonum === 'yeniSayfa' && styles.pillActive]}
                  onPress={() => setAnahtarKonum('yeniSayfa')}
                >
                  <Text style={[styles.pillText, anahtarKonum === 'yeniSayfa' && styles.pillTextActive]}>
                    Ayrı Sayfada
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.pill, anahtarKonum === 'sonSayfaAlti' && styles.pillActive]}
                  onPress={() => setAnahtarKonum('sonSayfaAlti')}
                >
                  <Text style={[styles.pillText, anahtarKonum === 'sonSayfaAlti' && styles.pillTextActive]}>
                    Son Sayfanın Altında
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.label}>Detaylı Anahtar (Ders/Konu/Kazanım)</Text>
                <Switch value={detayliCevapAnahtari} onValueChange={setDetayliCevapAnahtari} />
              </View>
            </>
          )}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity style={styles.confirmBtn} onPress={handleExport} disabled={exporting}>
            {exporting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="download-outline" size={20} color="#fff" />
                <Text style={styles.confirmText}>{format === 'pdf' ? 'PDF Oluştur' : 'Word Oluştur'}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    backgroundColor: '#1e3a8a',
    paddingTop: Platform.OS === 'ios' ? 50 : 16,
    paddingBottom: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 6, marginTop: 10 },
  rowGap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
  },
  pillActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  pillText: { fontWeight: '600', color: '#334155', fontSize: 13 },
  pillTextActive: { color: '#fff' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  logoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#2563eb',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#fff',
  },
  logoBtnText: { color: '#2563eb', fontWeight: '700', fontSize: 13 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  footer: { padding: 14, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e2e8f0' },
  confirmBtn: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#16a34a',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});

