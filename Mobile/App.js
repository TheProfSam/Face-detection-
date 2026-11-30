import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  ScrollView,
  SafeAreaView,
  Dimensions,
  LogBox,
  InteractionManager
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';

// Suppress dev red-box on network errors so UI stays usable
LogBox.ignoreAllLogs(true);

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CONTAINER_PAD = 16;      // horizontal padding around the image card
const CARD_BORDER = 2;         // border width of the imageCard
const CARD_WIDTH = SCREEN_WIDTH - CONTAINER_PAD * 2;
const CARD_INNER = CARD_WIDTH - CARD_BORDER * 2;
const CARD_HEIGHT = CARD_INNER * 1.15;

// ─── Helpers ───────────────────────────────────────────────
// Given real image dimensions and the container they sit inside
// (with resizeMode="contain"), compute the actual rendered rect
// so bounding boxes map pixel-perfect.
function computeContainLayout(imgW, imgH, containerW, containerH) {
  if (!imgW || !imgH) return { scale: 1, offsetX: 0, offsetY: 0 };
  const imgAspect = imgW / imgH;
  const contAspect = containerW / containerH;
  let scale, offsetX, offsetY;
  if (imgAspect > contAspect) {
    // image wider than container → pillar-boxed (gap top/bottom)
    scale = containerW / imgW;
    offsetX = 0;
    offsetY = (containerH - imgH * scale) / 2;
  } else {
    // image taller than container → letter-boxed (gap left/right)
    scale = containerH / imgH;
    offsetX = (containerW - imgW * scale) / 2;
    offsetY = 0;
  }
  return { scale, offsetX, offsetY };
}

// ─── App ───────────────────────────────────────────────────
export default function App() {
  const [imageUri, setImageUri] = useState(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(false);
  const [detections, setDetections] = useState([]);
  const [latency, setLatency] = useState(null);
  const [confThreshold, setConfThreshold] = useState(0.25);

  // Settings
  const [endpointUrl, setEndpointUrl] = useState(
    'https://predict-6b08f46b1522388bcc62ddd7-dproatj77a-nw.a.run.app/predict'
  );
  const [apiKey, setApiKey] = useState('');
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [tempApiKey, setTempApiKey] = useState('');
  const [tempEndpoint, setTempEndpoint] = useState(
    'https://predict-6b08f46b1522388bcc62ddd7-dproatj77a-nw.a.run.app/predict'
  );
  const [demoMode, setDemoMode] = useState(true); // start in demo since Cloud Run is 404
  const [testingEndpoint, setTestingEndpoint] = useState(false);

  // ─── Demo / Offline Simulation ─────────────────────────
  // Uses normalised 0-1 coords so boxes are always correct
  const runDemoInference = useCallback(() => {
    setLoading(true);
    setTimeout(() => {
      setLatency(98);
      setDetections([
        {
          name: 'Samuel',
          confidence: 0.984,
          box: { x1: 0.22, y1: 0.18, x2: 0.78, y2: 0.75 },
          _normalised: true,
        },
      ]);
      setLoading(false);
    }, 400);
  }, []);

  // ─── Camera ────────────────────────────────────────────
  const takePhoto = useCallback(async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Denied', 'Camera access is required.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]) processSelectedImage(result.assets[0]);
    } catch (e) {
      Alert.alert('Error', 'Camera failed: ' + e.message);
    }
  }, [demoMode, confThreshold, endpointUrl, apiKey]);

  // ─── Gallery ───────────────────────────────────────────
  const pickImage = useCallback(async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Denied', 'Gallery access is required.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (!result.canceled && result.assets?.[0]) processSelectedImage(result.assets[0]);
    } catch (e) {
      Alert.alert('Error', 'Gallery failed: ' + e.message);
    }
  }, [demoMode, confThreshold, endpointUrl, apiKey]);

  // ─── Process selected image ────────────────────────────
  const processSelectedImage = (asset) => {
    const w = asset.width || 640;
    const h = asset.height || 480;
    setImageUri(asset.uri);
    setImageSize({ width: w, height: h });
    setDetections([]);
    setLatency(null);

    // Defer network work so the image renders first (prevents freeze)
    InteractionManager.runAfterInteractions(() => {
      if (demoMode) {
        runDemoInference();
      } else {
        runInference(asset.uri, { width: w, height: h });
      }
    });
  };

  // ─── Cloud Inference ───────────────────────────────────
  const runInference = async (uri, size) => {
    setLoading(true);
    const t0 = Date.now();

    try {
      const form = new FormData();
      form.append('file', { uri, name: 'face.jpg', type: 'image/jpeg' });
      form.append('conf', confThreshold.toString());
      form.append('names', 'true');
      form.append('imgsz', '640');

      const headers = {};
      if (apiKey.trim()) {
        let k = apiKey.trim();
        if (k.toLowerCase().startsWith('bearer ')) k = k.slice(7).trim();
        headers['Authorization'] = `Bearer ${k}`;
      }

      const ac = new AbortController();
      const tid = setTimeout(() => ac.abort(), 15000);

      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers,
        body: form,
        signal: ac.signal,
      });
      clearTimeout(tid);
      setLatency(Date.now() - t0);

      if (!res.ok) {
        if (res.status === 401) throw new Error('401 — Enter your API key in Settings ⚙️');
        if (res.status === 404) throw new Error('404 — Cloud Run endpoint is stopped or expired');
        throw new Error(`Server ${res.status}`);
      }

      const data = await res.json();
      let results = data.images?.[0]?.results || data.results || [];
      setDetections(results);
    } catch (err) {
      console.warn('Inference:', err.message);
      const fallback = { text: 'Use Demo Mode', onPress: () => runDemoInference() };
      const settings = { text: 'Settings ⚙️', onPress: () => setSettingsVisible(true) };
      const dismiss = { text: 'Dismiss', style: 'cancel' };

      if (err.name === 'AbortError') {
        Alert.alert('Timeout', 'Server took too long (15 s).', [fallback, settings, dismiss]);
      } else if (err.message.includes('404')) {
        Alert.alert('Endpoint 404', 'Cloud Run deployment has stopped.', [fallback, settings, dismiss]);
      } else if (err.message.includes('401')) {
        Alert.alert('Unauthorized', err.message, [settings, fallback, dismiss]);
      } else {
        Alert.alert('Error', err.message, [fallback, dismiss]);
      }
    } finally {
      setLoading(false);
    }
  };

  // ─── Computed values ───────────────────────────────────
  const activeDetections = detections.filter((d) => (d.confidence || 0) >= confThreshold);
  const layout = computeContainLayout(imageSize.width, imageSize.height, CARD_INNER, CARD_HEIGHT);

  // ─── Render ────────────────────────────────────────────
  return (
    <SafeAreaView style={S.root}>
      <StatusBar style="light" />

      {/* ── Header ── */}
      <View style={S.header}>
        <View style={S.headerLeft}>
          <View style={S.logoBadge}>
            <Text style={S.logoLetter}>AI</Text>
          </View>
          <View>
            <Text style={S.headerTitle}>Samuel Face ID</Text>
            <Text style={S.headerSub}>
              YOLOv8n · {demoMode ? 'Demo Mode' : 'Cloud Run'}
            </Text>
          </View>
        </View>
        <TouchableOpacity
          style={S.gearBtn}
          onPress={() => {
            setTempApiKey(apiKey);
            setTempEndpoint(endpointUrl);
            setSettingsVisible(true);
          }}
        >
          <Text style={S.gearIcon}>⚙️</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={S.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        {/* ── Image Viewport ── */}
        <View style={S.imageCard}>
          {imageUri ? (
            <View style={S.imageWrap}>
              <Image
                source={{ uri: imageUri }}
                style={S.image}
                resizeMode="contain"
              />

              {/* Bounding Boxes */}
              {imageSize.width > 0 &&
                activeDetections.map((det, idx) => {
                  const raw = det.box || {};
                  // If the detection came from demo mode it uses 0-1 normalised coords
                  const isNorm = det._normalised;
                  const imgW = imageSize.width;
                  const imgH = imageSize.height;

                  // Convert to pixel-in-container space
                  const x1px = isNorm ? raw.x1 * imgW : raw.x1;
                  const y1px = isNorm ? raw.y1 * imgH : raw.y1;
                  const x2px = isNorm ? raw.x2 * imgW : raw.x2;
                  const y2px = isNorm ? raw.y2 * imgH : raw.y2;

                  const left = layout.offsetX + x1px * layout.scale;
                  const top_ = layout.offsetY + y1px * layout.scale;
                  const w = (x2px - x1px) * layout.scale;
                  const h = (y2px - y1px) * layout.scale;

                  const label = det.name || (det.class != null ? `Class ${det.class}` : 'Samuel');
                  const conf = Math.round((det.confidence || 0) * 100);

                  return (
                    <View key={idx} style={[S.bbox, { left, top: top_, width: w, height: h }]}>
                      <View style={S.bboxLabel}>
                        <Text style={S.bboxText}>
                          {label} {conf}%
                        </Text>
                      </View>
                    </View>
                  );
                })}
            </View>
          ) : (
            <View style={S.placeholder}>
              <Text style={S.phIcon}>📸</Text>
              <Text style={S.phTitle}>No Image Captured</Text>
              <Text style={S.phSub}>Tap "Take Photo" or "Gallery" below</Text>
            </View>
          )}

          {/* Loading overlay */}
          {loading && (
            <View style={S.loadingOverlay}>
              <ActivityIndicator size="large" color="#10B981" />
              <Text style={S.loadingText}>Running YOLO Detection…</Text>
            </View>
          )}
        </View>

        {/* ── Results bar ── */}
        <View style={S.statsRow}>
          <View style={S.statCell}>
            <Text style={S.statLabel}>Faces</Text>
            <Text style={S.statVal}>{activeDetections.length}</Text>
          </View>
          <View style={S.statDiv} />
          <View style={S.statCell}>
            <Text style={S.statLabel}>Class</Text>
            <Text style={S.statVal}>
              {activeDetections[0]?.name || '--'}
            </Text>
          </View>
          <View style={S.statDiv} />
          <View style={S.statCell}>
            <Text style={S.statLabel}>Latency</Text>
            <Text style={S.statVal}>{latency != null ? `${latency} ms` : '--'}</Text>
          </View>
        </View>

        {/* ── Threshold selectors ── */}
        <View style={S.threshCard}>
          <Text style={S.threshTitle}>
            Confidence: {Math.round(confThreshold * 100)}%
          </Text>
          <View style={S.threshRow}>
            {[0.25, 0.45, 0.65, 0.85].map((v) => (
              <TouchableOpacity
                key={v}
                style={[S.threshBtn, confThreshold === v && S.threshBtnOn]}
                onPress={() => setConfThreshold(v)}
              >
                <Text style={[S.threshTxt, confThreshold === v && S.threshTxtOn]}>
                  {Math.round(v * 100)}%
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* ── Bottom action bar ── */}
      <View style={S.bottomBar}>
        <TouchableOpacity style={S.secBtn} onPress={pickImage}>
          <Text style={S.secBtnTxt}>🖼️ Gallery</Text>
        </TouchableOpacity>
        <TouchableOpacity style={S.priBtn} onPress={takePhoto}>
          <Text style={S.priBtnTxt}>📷 Take Photo</Text>
        </TouchableOpacity>
      </View>

      {/* ── Settings Modal ── */}
      <Modal visible={settingsVisible} animationType="slide" transparent>
        <View style={S.modalBg}>
          <View style={S.modalCard}>
            <Text style={S.modalTitle}>Inference Settings</Text>

            {/* Demo toggle */}
            <TouchableOpacity
              style={[S.demoBtn, demoMode && S.demoBtnOn]}
              onPress={() => setDemoMode((prev) => !prev)}
            >
              <Text style={[S.demoTxt, demoMode && S.demoTxtOn]}>
                {demoMode
                  ? '✅ Demo Mode ON (offline)'
                  : '⚡ Demo Mode OFF (Cloud Run)'}
              </Text>
            </TouchableOpacity>

            <Text style={S.fieldLabel}>Ultralytics API Key:</Text>
            <TextInput
              style={S.input}
              value={tempApiKey}
              onChangeText={setTempApiKey}
              placeholder="ul_xxxxxxxxxxxxxxxxxxxx"
              placeholderTextColor="#9CA3AF"
            />

            <Text style={S.fieldLabel}>Cloud Run Endpoint URL:</Text>
            <TextInput
              style={S.input}
              value={tempEndpoint}
              onChangeText={setTempEndpoint}
              placeholder="https://...run.app/predict"
              placeholderTextColor="#9CA3AF"
            />

            {/* Test endpoint */}
            <TouchableOpacity
              style={S.testBtn}
              disabled={testingEndpoint}
              onPress={async () => {
                if (!tempEndpoint.trim()) {
                  Alert.alert('Empty URL', 'Enter an endpoint first.');
                  return;
                }
                setTestingEndpoint(true);
                try {
                  const ac = new AbortController();
                  const t = setTimeout(() => ac.abort(), 6000);
                  const r = await fetch(tempEndpoint.trim(), { method: 'GET', signal: ac.signal });
                  clearTimeout(t);
                  Alert.alert(
                    r.status === 404 ? '404 – Inactive' : 'Reachable ✓',
                    r.status === 404
                      ? 'Deployment is stopped on platform.ultralytics.com.'
                      : `HTTP ${r.status}`
                  );
                } catch (e) {
                  Alert.alert('Unreachable', e.message);
                } finally {
                  setTestingEndpoint(false);
                }
              }}
            >
              <Text style={S.testTxt}>
                {testingEndpoint ? 'Pinging…' : '🔍 Test Endpoint'}
              </Text>
            </TouchableOpacity>

            <View style={S.modalBtns}>
              <TouchableOpacity
                style={S.cancelBtn}
                onPress={() => setSettingsVisible(false)}
              >
                <Text style={S.cancelTxt}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={S.saveBtn}
                onPress={() => {
                  setApiKey(tempApiKey);
                  if (tempEndpoint.trim()) setEndpointUrl(tempEndpoint.trim());
                  setSettingsVisible(false);
                  Alert.alert('Saved', 'Settings updated.');
                }}
              >
                <Text style={S.saveTxt}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ─── Styles ──────────────────────────────────────────────
const S = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#083326' },

  // Header
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: '#0C3B2E', borderBottomWidth: 1, borderBottomColor: '#125442',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoBadge: {
    width: 36, height: 36, borderRadius: 10, backgroundColor: '#10B981',
    alignItems: 'center', justifyContent: 'center',
  },
  logoLetter: { color: '#083326', fontWeight: 'bold', fontSize: 16 },
  headerTitle: { color: '#FFF', fontWeight: 'bold', fontSize: 16 },
  headerSub: { color: '#6EE7B7', fontSize: 11 },
  gearBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: '#125442',
    alignItems: 'center', justifyContent: 'center',
  },
  gearIcon: { fontSize: 18 },

  // Scroll
  scroll: { padding: CONTAINER_PAD, gap: 14 },

  // Image card
  imageCard: {
    width: CARD_WIDTH, height: CARD_HEIGHT + CARD_BORDER * 2,
    backgroundColor: '#0C3B2E', borderRadius: 20, overflow: 'hidden',
    borderWidth: CARD_BORDER, borderColor: '#125442',
    justifyContent: 'center', alignItems: 'center',
  },
  imageWrap: { width: CARD_INNER, height: CARD_HEIGHT, position: 'relative' },
  image: { width: '100%', height: '100%' },

  // Placeholder
  placeholder: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  phIcon: { fontSize: 48, marginBottom: 8 },
  phTitle: { color: '#E5E7EB', fontWeight: 'bold', fontSize: 16 },
  phSub: { color: '#9CA3AF', fontSize: 12, textAlign: 'center', marginTop: 4 },

  // Loading
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(8,51,38,0.85)', justifyContent: 'center', alignItems: 'center',
    zIndex: 10,
  },
  loadingText: { color: '#FFF', marginTop: 12, fontWeight: '600', fontSize: 13 },

  // Bounding box
  bbox: {
    position: 'absolute', borderWidth: 2.5, borderColor: '#10B981',
    backgroundColor: 'rgba(16,185,129,0.12)',
  },
  bboxLabel: {
    position: 'absolute', top: -22, left: 0,
    backgroundColor: '#0C3B2E', borderColor: '#10B981', borderWidth: 1,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4,
  },
  bboxText: { color: '#FFF', fontSize: 11, fontWeight: 'bold' },

  // Stats row
  statsRow: {
    flexDirection: 'row', backgroundColor: '#0C3B2E', borderRadius: 18,
    paddingVertical: 14, paddingHorizontal: 12, borderWidth: 1, borderColor: '#125442',
  },
  statCell: { flex: 1, alignItems: 'center' },
  statLabel: { color: '#9CA3AF', fontSize: 11, fontWeight: '500' },
  statVal: { color: '#FFF', fontSize: 16, fontWeight: 'bold', marginTop: 3 },
  statDiv: { width: 1, backgroundColor: '#125442', height: '80%', alignSelf: 'center' },

  // Threshold
  threshCard: {
    backgroundColor: '#0C3B2E', borderRadius: 18, padding: 14,
    borderWidth: 1, borderColor: '#125442',
  },
  threshTitle: { color: '#E5E7EB', fontSize: 12, fontWeight: '600', marginBottom: 8 },
  threshRow: { flexDirection: 'row', gap: 8 },
  threshBtn: {
    flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: '#083326',
    borderWidth: 1, borderColor: '#125442', alignItems: 'center',
  },
  threshBtnOn: { backgroundColor: '#10B981', borderColor: '#10B981' },
  threshTxt: { color: '#9CA3AF', fontSize: 12, fontWeight: '600' },
  threshTxtOn: { color: '#083326', fontWeight: 'bold' },

  // Bottom bar
  bottomBar: {
    flexDirection: 'row', padding: 16, backgroundColor: '#0C3B2E',
    borderTopWidth: 1, borderTopColor: '#125442', gap: 12,
  },
  secBtn: {
    flex: 1, backgroundColor: '#125442', paddingVertical: 14, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
  },
  secBtnTxt: { color: '#FFF', fontWeight: 'bold', fontSize: 14 },
  priBtn: {
    flex: 1.5, backgroundColor: '#10B981', paddingVertical: 14, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#10B981', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
  },
  priBtnTxt: { color: '#083326', fontWeight: 'bold', fontSize: 14 },

  // Modal
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: '#0C3B2E', borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 24, borderWidth: 1, borderColor: '#125442',
  },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', marginBottom: 16 },
  demoBtn: {
    backgroundColor: '#083326', borderWidth: 1, borderColor: '#125442',
    paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12,
    alignItems: 'center', marginBottom: 12,
  },
  demoBtnOn: { backgroundColor: '#10B981', borderColor: '#059669' },
  demoTxt: { color: '#6EE7B7', fontWeight: 'bold', fontSize: 13 },
  demoTxtOn: { color: '#083326' },
  fieldLabel: { color: '#6EE7B7', fontSize: 12, fontWeight: '600', marginTop: 8, marginBottom: 4 },
  input: {
    backgroundColor: '#083326', borderWidth: 1, borderColor: '#125442',
    borderRadius: 12, padding: 10, color: '#FFF', fontSize: 12, fontFamily: 'monospace',
  },
  testBtn: {
    marginTop: 10, backgroundColor: '#125442', paddingVertical: 10,
    borderRadius: 10, alignItems: 'center',
  },
  testTxt: { color: '#6EE7B7', fontWeight: '600', fontSize: 12 },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 10, backgroundColor: '#125442' },
  cancelTxt: { color: '#FFF', fontWeight: '600', fontSize: 13 },
  saveBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 10, backgroundColor: '#10B981' },
  saveTxt: { color: '#083326', fontWeight: 'bold', fontSize: 13 },
});
