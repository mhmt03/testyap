import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';

interface Props {
  visible: boolean;
  imageUri: string | null;
  onClose: () => void;
  onCropped: (dataUrl: string) => void;
}

export function ImageCropperModal({ visible, imageUri, onClose, onCropped }: Props) {
  const [leftPct, setLeftPct] = useState(0);
  const [rightPct, setRightPct] = useState(0);
  const [topPct, setTopPct] = useState(0);
  const [bottomPct, setBottomPct] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (!visible || !imageUri) return;
    setLeftPct(0);
    setRightPct(0);
    setTopPct(0);
    setBottomPct(0);
    setRotation(0);
    Image.getSize(
      imageUri,
      (w, h) => setImgSize({ w, h }),
      () => setImgSize(null)
    );
  }, [visible, imageUri]);

  const adjust = (setter: React.Dispatch<React.SetStateAction<number>>, delta: number, opposite: number) => {
    setter((prev) => {
      const next = Math.max(0, Math.min(45, prev + delta));
      return next + opposite >= 90 ? prev : next;
    });
  };

  const handleApply = async () => {
    if (!imageUri) return;
    setApplying(true);
    try {
      const actions: ImageManipulator.Action[] = [];
      if (rotation % 360 !== 0) {
        actions.push({ rotate: rotation % 360 });
      }
      let targetW = imgSize?.w || 0;
      let targetH = imgSize?.h || 0;
      if (rotation % 180 !== 0 && targetW && targetH) {
        [targetW, targetH] = [targetH, targetW];
      }
      if (targetW > 0 && targetH > 0 && (leftPct > 0 || rightPct > 0 || topPct > 0 || bottomPct > 0)) {
        const originX = Math.round((leftPct / 100) * targetW);
        const originY = Math.round((topPct / 100) * targetH);
        const width = Math.max(20, Math.round(((100 - leftPct - rightPct) / 100) * targetW));
        const height = Math.max(20, Math.round(((100 - topPct - bottomPct) / 100) * targetH));
        actions.push({ crop: { originX, originY, width, height } });
      }
      const res = await ImageManipulator.manipulateAsync(imageUri, actions, {
        compress: 0.9,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      });
      if (res.base64) {
        onCropped(`data:image/jpeg;base64,${res.base64}`);
      } else {
        onCropped(res.uri);
      }
    } catch {
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Form Görselini Kırp / Döndür</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color="#334155" />
            </TouchableOpacity>
          </View>

          {imageUri && (
            <View style={styles.previewBox}>
              <Image
                source={{ uri: imageUri }}
                style={[styles.previewImg, { transform: [{ rotate: `${rotation}deg` }] }]}
                resizeMode="contain"
              />
              <View
                pointerEvents="none"
                style={[
                  styles.cropFrame,
                  {
                    left: `${leftPct}%`,
                    right: `${rightPct}%`,
                    top: `${topPct}%`,
                    bottom: `${bottomPct}%`,
                  },
                ]}
              />
            </View>
          )}

          <View style={styles.controlsGrid}>
            {[
              { label: 'Üst', val: topPct, set: setTopPct, opp: bottomPct },
              { label: 'Alt', val: bottomPct, set: setBottomPct, opp: topPct },
              { label: 'Sol', val: leftPct, set: setLeftPct, opp: rightPct },
              { label: 'Sağ', val: rightPct, set: setRightPct, opp: leftPct },
            ].map((edge) => (
              <View key={edge.label} style={styles.edgeBox}>
                <Text style={styles.edgeLabel}>{edge.label}: %{edge.val}</Text>
                <View style={styles.edgeBtns}>
                  <TouchableOpacity style={styles.stepBtn} onPress={() => adjust(edge.set, -5, edge.opp)}>
                    <Text style={styles.stepBtnTxt}>-</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.stepBtn} onPress={() => adjust(edge.set, 5, edge.opp)}>
                    <Text style={styles.stepBtnTxt}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.rotateBtn} onPress={() => setRotation((r) => (r + 90) % 360)}>
              <Ionicons name="refresh" size={16} color="#1e3a8a" />
              <Text style={styles.rotateBtnTxt}>90° Döndür</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.applyBtn} onPress={handleApply} disabled={applying}>
              {applying ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={styles.applyBtnTxt}>Kırpmayı Uygula</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.7)', justifyContent: 'center', padding: 16 },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 14, gap: 12 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  previewBox: { width: '100%', height: 260, backgroundColor: '#0f172a', borderRadius: 10, overflow: 'hidden', position: 'relative' },
  previewImg: { width: '100%', height: '100%' },
  cropFrame: { position: 'absolute', borderWidth: 2, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.08)' },
  controlsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  edgeBox: { width: '48%', backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, padding: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  edgeLabel: { fontSize: 12, fontWeight: '700', color: '#334155' },
  edgeBtns: { flexDirection: 'row', gap: 6 },
  stepBtn: { width: 26, height: 26, borderRadius: 6, backgroundColor: '#e2e8f0', alignItems: 'center', justifyContent: 'center' },
  stepBtnTxt: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  footer: { flexDirection: 'row', gap: 8 },
  rotateBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#bfdbfe', paddingVertical: 10, borderRadius: 8 },
  rotateBtnTxt: { fontSize: 13, fontWeight: '700', color: '#1e3a8a' },
  applyBtn: { flex: 1.5, alignItems: 'center', justifyContent: 'center', backgroundColor: '#16a34a', paddingVertical: 10, borderRadius: 8 },
  applyBtnTxt: { fontSize: 13, fontWeight: '800', color: '#fff' },
});
