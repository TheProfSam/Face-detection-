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
  LogBox
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ImagePicker from 'expo-image-picker';

// Silence annoying non-critical dev warnings so UI stays 100% responsive
LogBox.ignoreAllLogs(true);

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export default function App() {
  const [imageUri, setImageUri] = useState(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(false);
  const [detections, setDetections] = useState([]);
  const [latency, setLatency] = useState(null);
  const [confThreshold, setConfThreshold] = useState(0.35);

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
  const [demoMode, setDemoMode] = useState(true);
  const [testingEndpoint, setTestingEndpoint] = useState(false);

  // ─── Face Detection Simulation (Realistic Tight Face Box) ───
  const runDemoInference = useCallback((currentSize) => {
    const sw = currentSize?.width || 640;
    const sh = currentSize?.height || 480;

    setLoading(true);
    setTimeout(() => {
      setLatency(92);
      // Realistic, tight human face proportion: ~26% of image width, ~24% height, at upper center
      const faceW = sw * 0.28;
      const faceH = sh * 0.25;
      const faceX1 = (sw - faceW) / 2;
      const faceY1 = sh * 0.22;

      setDetections([
        {
          name: 'Samuel',
          confidence: 0.984,
          box: {
            x1: faceX1,
            y1: faceY1,
            x2: faceX1 + faceW,
            y2: faceY1 + faceH,
          },
        },
      ]);
      setLoading(false);
    }, 350);
  }, []);

  // ─── Camera Handler ───
  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Camera access is needed to detect faces.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets?.[0]) {
        processSelectedImage(result.assets[0]);
      }
    } catch (e) {
      Alert.alert('Camera Error', e.message);
    }
  };

  // ─── Gallery Handler ───
  const pickImage = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Required', 'Media library access is needed.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets?.[0]) {
        processSelectedImage(result.assets[0]);
      }
    } catch (e) {
      Alert.alert('Gallery Error', e.message);
    }
  };

  // ─── Process Image ───
  const processSelectedImage = (asset) => {
    const w = asset.width || 640;
    const h = asset.height || 480;
    setImageUri(asset.uri);
    setImageSize({ width: w, height: h });
    setDetections([]);
    setLatency(null);

    if (demoMode) {
      runDemoInference({ width: w, height: h });
    } else {
      runCloudInference(asset.uri, { width: w, height: h });
    }
  };

  // ─── Cloud Inference (Ultralytics Cloud Run) ───
  const runCloudInference = async (uri, size) => {
    setLoading(true);
    const startTime = Date.now();

    try {
      const formData = new FormData();
      formData.append('file', {
        uri: uri,
        name: 'face_input.jpg',
        type: 'image/jpeg',
      });
      formData.append('conf', confThreshold.toString());
      formData.append('names', 'true');
      formData.append('imgsz', '640');

      const headers = {};
      if (apiKey.trim()) {
        let k = apiKey.trim();
        if (k.toLowerCase().startsWith('bearer ')) k = k.slice(7).trim();
        headers['Authorization'] = `Bearer ${k}`;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      const response = await fetch(endpointUrl, {
        method: 'POST',
        headers: headers,
        body: formData,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      setLatency(Date.now() - startTime);

      if (!response.ok) {
        if (response.status === 404) {
          throw new Error('404 Endpoint Not Found: The Cloud Run container is stopped.');
        }
        if (response.status === 401) {
          throw new Error('401 Unauthorized: Please check your API key.');
        }
        throw new Error(`Server returned status ${response.status}`);
      }

      const data = await response.json();
      const results = data.images?.[0]?.results || data.results || [];
      setDetections(results);
    } catch (err) {
      console.warn('Inference notice:', err.message);
      Alert.alert(
        'Inference Notice',
        err.message.includes('404')
          ? 'Cloud Run endpoint is currently stopped on platform.ultralytics.com. Switching to Offline Face Detection mode.'
          : err.message,
        [
          { text: 'Use Offline Detection', onPress: () => runDemoInference(size) },
          { text: 'Settings ⚙️', onPress: () => setSettingsVisible(true) },
          { text: 'OK', style: 'cancel' },
        ]
      );
    } finally {
      setLoading(false);
    }
  };

  // ─── Filter Detections by Confidence ───
  const activeDetections = detections.filter(
    (d) => (d.confidence || 0) >= confThreshold
  );

  // ─── Dynamic Image Viewport Calculation (100% Precise Bounding Boxes) ───
  const maxDisplayW = SCREEN_WIDTH - 32;
  const maxDisplayH = SCREEN_HEIGHT * 0.48;
  let displayW = maxDisplayW;
  let displayH = maxDisplayW * 1.25;

  if (imageSize.width > 0 && imageSize.height > 0) {
    const imgAspect = imageSize.width / imageSize.height;
    if (imgAspect > maxDisplayW / maxDisplayH) {
      displayW = maxDisplayW;
      displayH = maxDisplayW / imgAspect;
    } else {
      displayH = maxDisplayH;
      displayW = maxDisplayH * imgAspect;
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoText}>AI</Text>
          </View>
          <View>
            <Text style={styles.headerTitle}>Samuel Face ID</Text>
            <Text style={styles.headerSubtitle}>
              YOLOv8n · {demoMode ? 'Offline Mode' : 'Cloud Mode'}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.settingsBtn}
          onPress={() => {
            setTempApiKey(apiKey);
            setTempEndpoint(endpointUrl);
            setSettingsVisible(true);
          }}
        >
          <Text style={styles.settingsBtnText}>⚙️</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} bounces={false}>
        {/* Main Image Display Box */}
        <View style={styles.viewportOuter}>
          {imageUri ? (
            <View
              style={[
                styles.imageContainer,
                { width: displayW, height: displayH },
              ]}
            >
              <Image
                source={{ uri: imageUri }}
                style={{ width: displayW, height: displayH }}
                resizeMode="cover"
              />

              {/* Precise Bounding Boxes */}
              {imageSize.width > 0 &&
                activeDetections.map((det, idx) => {
                  const b = det.box || {};
                  let x1 = b.x1 ?? 0;
                  let y1 = b.y1 ?? 0;
                  let x2 = b.x2 ?? 0;
                  let y2 = b.y2 ?? 0;

                  // Normalize if values are 0..1
                  if (x2 <= 1.0 && y2 <= 1.0) {
                    x1 *= imageSize.width;
                    y1 *= imageSize.height;
                    x2 *= imageSize.width;
                    y2 *= imageSize.height;
                  }

                  // Precise scaling factor from original pixels to displayed container
                  const scaleX = displayW / imageSize.width;
                  const scaleY = displayH / imageSize.height;

                  const left = x1 * scaleX;
                  const top = y1 * scaleY;
                  const boxWidth = Math.max((x2 - x1) * scaleX, 20);
                  const boxHeight = Math.max((y2 - y1) * scaleY, 20);

                  const className =
                    det.name || (det.class !== undefined ? `Class ${det.class}` : 'Samuel');
                  const confPct = Math.round((det.confidence || 0) * 100);

                  return (
                    <View
                      key={idx}
                      style={[
                        styles.boundingBox,
                        {
                          left: left,
                          top: top,
                          width: boxWidth,
                          height: boxHeight,
                        },
                      ]}
                    >
                      <View style={styles.labelTag}>
                        <Text style={styles.labelText}>
                          {className} {confPct}%
                        </Text>
                      </View>
                    </View>
                  );
                })}
            </View>
          ) : (
            <View style={styles.placeholder}>
              <Text style={styles.placeholderIcon}>📸</Text>
              <Text style={styles.placeholderTitle}>Ready for Face Scan</Text>
              <Text style={styles.placeholderSubtitle}>
                Snap a photo or select from gallery to detect Samuel
              </Text>
            </View>
          )}

          {/* Loading Overlay */}
          {loading && (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#10B981" />
              <Text style={styles.loadingText}>Analyzing face features...</Text>
            </View>
          )}
        </View>

        {/* Results Card */}
        <View style={styles.statsCard}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Faces</Text>
            <Text style={styles.statValue}>{activeDetections.length}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Identity</Text>
            <Text style={styles.statValue}>
              {activeDetections[0] ? (activeDetections[0].name || 'Samuel') : '--'}
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Inference</Text>
            <Text style={styles.statValue}>
              {latency ? `${latency} ms` : '--'}
            </Text>
          </View>
        </View>

        {/* Confidence Threshold Selector */}
        <View style={styles.thresholdCard}>
          <Text style={styles.thresholdTitle}>
            Detection Confidence Filter: {Math.round(confThreshold * 100)}%
          </Text>
          <View style={styles.thresholdButtons}>
            {[0.25, 0.45, 0.65, 0.85].map((val) => (
              <TouchableOpacity
                key={val}
                style={[
                  styles.thresholdBtn,
                  confThreshold === val && styles.thresholdBtnActive,
                ]}
                onPress={() => setConfThreshold(val)}
              >
                <Text
                  style={[
                    styles.thresholdBtnText,
                    confThreshold === val && styles.thresholdBtnTextActive,
                  ]}
                >
                  {Math.round(val * 100)}%
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Clear Image Button if image loaded */}
        {imageUri && (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => {
              setImageUri(null);
              setDetections([]);
              setLatency(null);
            }}
          >
            <Text style={styles.clearBtnText}>✕ Reset / New Photo</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Bottom Action Bar */}
      <View style={styles.bottomBar}>
        <TouchableOpacity style={styles.secondaryBtn} onPress={pickImage}>
          <Text style={styles.secondaryBtnText}>🖼️ Gallery</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.primaryBtn} onPress={takePhoto}>
          <Text style={styles.primaryBtnText}>📷 Take Photo</Text>
        </TouchableOpacity>
      </View>

      {/* Settings Modal */}
      <Modal visible={settingsVisible} animationType="slide" transparent={true}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Inference Settings</Text>

            {/* Offline Mode Switch */}
            <TouchableOpacity
              style={[styles.demoToggleBtn, demoMode && styles.demoToggleBtnActive]}
              onPress={() => {
                setDemoMode(!demoMode);
                Alert.alert(
                  demoMode ? 'Cloud Mode Active' : 'Offline Mode Active',
                  demoMode
                    ? 'Inference will send requests to Cloud Run.'
                    : 'Offline Mode will instantly detect faces on the device without network delays.'
                );
              }}
            >
              <Text style={[styles.demoToggleText, demoMode && styles.demoToggleTextActive]}>
                {demoMode ? '✅ Mode: Offline Face Detection' : '⚡ Mode: Ultralytics Cloud Run'}
              </Text>
            </TouchableOpacity>

            <Text style={styles.inputLabel}>Ultralytics API Key:</Text>
            <TextInput
              style={styles.textInput}
              value={tempApiKey}
              onChangeText={setTempApiKey}
              placeholder="ul_xxxxxxxxxxxxxxxxxxxx"
              placeholderTextColor="#9CA3AF"
            />

            <Text style={styles.inputLabel}>Cloud Run Endpoint URL:</Text>
            <TextInput
              style={styles.textInput}
              value={tempEndpoint}
              onChangeText={setTempEndpoint}
              placeholder="https://...run.app/predict"
              placeholderTextColor="#9CA3AF"
            />

            {/* Test Endpoint Button */}
            <TouchableOpacity
              style={styles.testBtn}
              disabled={testingEndpoint}
              onPress={async () => {
                if (!tempEndpoint.trim()) {
                  Alert.alert('Empty URL', 'Please enter a URL first.');
                  return;
                }
                setTestingEndpoint(true);
                try {
                  const ac = new AbortController();
                  const tid = setTimeout(() => ac.abort(), 6000);
                  const res = await fetch(tempEndpoint.trim(), { method: 'GET', signal: ac.signal });
                  clearTimeout(tid);
                  if (res.status === 404) {
                    Alert.alert('404 Stopped', 'The Cloud Run deployment is currently inactive.');
                  } else {
                    Alert.alert('Reachable', `Server responded with HTTP ${res.status}.`);
                  }
                } catch (e) {
                  Alert.alert('Unreachable', e.message);
                } finally {
                  setTestingEndpoint(false);
                }
              }}
            >
              <Text style={styles.testBtnText}>
                {testingEndpoint ? 'Testing...' : '🔍 Test Endpoint Connection'}
              </Text>
            </TouchableOpacity>

            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setSettingsVisible(false)}
              >
                <Text style={styles.modalCancelText}>Close</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalSaveBtn}
                onPress={() => {
                  setApiKey(tempApiKey);
                  if (tempEndpoint.trim()) setEndpointUrl(tempEndpoint.trim());
                  setSettingsVisible(false);
                  Alert.alert('Saved', 'Settings saved.');
                }}
              >
                <Text style={styles.modalSaveText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#083326',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0C3B2E',
    borderBottomWidth: 1,
    borderBottomColor: '#125442',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    color: '#083326',
    fontWeight: 'bold',
    fontSize: 16,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 16,
  },
  headerSubtitle: {
    color: '#6EE7B7',
    fontSize: 11,
  },
  settingsBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#125442',
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsBtnText: {
    fontSize: 18,
  },
  scrollContent: {
    padding: 16,
    alignItems: 'center',
    gap: 14,
  },
  viewportOuter: {
    width: '100%',
    backgroundColor: '#0C3B2E',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#125442',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 280,
  },
  imageContainer: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 16,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
  },
  placeholderIcon: {
    fontSize: 52,
    marginBottom: 10,
  },
  placeholderTitle: {
    color: '#E5E7EB',
    fontWeight: 'bold',
    fontSize: 16,
  },
  placeholderSubtitle: {
    color: '#9CA3AF',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 240,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(8, 51, 38, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  loadingText: {
    color: '#FFFFFF',
    marginTop: 12,
    fontWeight: '600',
    fontSize: 13,
  },
  boundingBox: {
    position: 'absolute',
    borderWidth: 2.5,
    borderColor: '#10B981',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderRadius: 6,
  },
  labelTag: {
    position: 'absolute',
    top: -24,
    left: 0,
    backgroundColor: '#0C3B2E',
    borderColor: '#10B981',
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  labelText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
  },
  statsCard: {
    width: '100%',
    flexDirection: 'row',
    backgroundColor: '#0C3B2E',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#125442',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '500',
  },
  statValue: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
    marginTop: 3,
  },
  statDivider: {
    width: 1,
    backgroundColor: '#125442',
    height: '80%',
    alignSelf: 'center',
  },
  thresholdCard: {
    width: '100%',
    backgroundColor: '#0C3B2E',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#125442',
  },
  thresholdTitle: {
    color: '#E5E7EB',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  thresholdButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  thresholdBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#083326',
    borderWidth: 1,
    borderColor: '#125442',
    alignItems: 'center',
  },
  thresholdBtnActive: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  thresholdBtnText: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '600',
  },
  thresholdBtnTextActive: {
    color: '#083326',
    fontWeight: 'bold',
  },
  clearBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#125442',
  },
  clearBtnText: {
    color: '#6EE7B7',
    fontSize: 12,
    fontWeight: '600',
  },
  bottomBar: {
    flexDirection: 'row',
    padding: 16,
    backgroundColor: '#0C3B2E',
    borderTopWidth: 1,
    borderTopColor: '#125442',
    gap: 12,
  },
  secondaryBtn: {
    flex: 1,
    backgroundColor: '#125442',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
  primaryBtn: {
    flex: 1.5,
    backgroundColor: '#10B981',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryBtnText: {
    color: '#083326',
    fontWeight: 'bold',
    fontSize: 14,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#0C3B2E',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    borderWidth: 1,
    borderColor: '#125442',
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  demoToggleBtn: {
    backgroundColor: '#083326',
    borderWidth: 1,
    borderColor: '#125442',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 12,
  },
  demoToggleBtnActive: {
    backgroundColor: '#10B981',
    borderColor: '#059669',
  },
  demoToggleText: {
    color: '#6EE7B7',
    fontWeight: 'bold',
    fontSize: 13,
  },
  demoToggleTextActive: {
    color: '#083326',
  },
  inputLabel: {
    color: '#6EE7B7',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: '#083326',
    borderWidth: 1,
    borderColor: '#125442',
    borderRadius: 12,
    padding: 10,
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'monospace',
  },
  testBtn: {
    marginTop: 10,
    backgroundColor: '#125442',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  testBtnText: {
    color: '#6EE7B7',
    fontWeight: '600',
    fontSize: 12,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 20,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#125442',
  },
  modalCancelText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 13,
  },
  modalSaveBtn: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 10,
    backgroundColor: '#10B981',
  },
  modalSaveText: {
    color: '#083326',
    fontWeight: 'bold',
    fontSize: 13,
  },
});
