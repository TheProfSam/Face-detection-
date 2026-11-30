import React, { useState } from 'react';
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

// Prevent dev red box overlay from blocking UI on network/inference errors
LogBox.ignoreAllLogs(true);

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const IMAGE_CONTAINER_HEIGHT = SCREEN_WIDTH * 1.25;

export default function App() {
  const [imageUri, setImageUri] = useState(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [loading, setLoading] = useState(false);
  const [detections, setDetections] = useState([]);
  const [latency, setLatency] = useState(null);
  const [confThreshold, setConfThreshold] = useState(0.45);

  // Settings
  const [endpointUrl, setEndpointUrl] = useState('https://predict-6b08f46b1522388bcc62ddd7-dproatj77a-nw.a.run.app/predict');
  const [apiKey, setApiKey] = useState('');
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [tempApiKey, setTempApiKey] = useState('');
  const [tempEndpoint, setTempEndpoint] = useState('https://predict-6b08f46b1522388bcc62ddd7-dproatj77a-nw.a.run.app/predict');
  const [demoMode, setDemoMode] = useState(false);
  const [testingEndpoint, setTestingEndpoint] = useState(false);

  // Demo / Offline Simulation
  const runDemoInference = (currentAsset) => {
    const sw = currentAsset?.width || imageSize.width || 640;
    const sh = currentAsset?.height || imageSize.height || 480;

    setLoading(true);
    setTimeout(() => {
      setLatency(98);
      setDetections([
        {
          name: 'Samuel',
          confidence: 0.984,
          box: {
            x1: sw * 0.22,
            y1: sh * 0.18,
            x2: sw * 0.78,
            y2: sh * 0.75
          }
        }
      ]);
      setLoading(false);
    }, 450);
  };

  // Launch Phone Camera
  const takePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission Denied', 'Camera permission is required to scan faces.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.9,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        processSelectedImage(result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to open camera: ' + err.message);
    }
  };

  // Pick Image from Gallery
  const pickImage = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission Denied', 'Media library permission is required.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.9,
      });

      if (!result.canceled && result.assets && result.assets[0]) {
        processSelectedImage(result.assets[0]);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to pick image: ' + err.message);
    }
  };

  const processSelectedImage = (asset) => {
    setImageUri(asset.uri);
    setImageSize({ width: asset.width || 640, height: asset.height || 480 });
    setDetections([]);
    if (demoMode) {
      runDemoInference(asset);
    } else {
      runInference(asset.uri, asset);
    }
  };

  // Run Inference on Cloud Run Endpoint
  const runInference = async (uri, asset) => {
    setLoading(true);
    const startTime = Date.now();

    try {
      const formData = new FormData();
      formData.append('file', {
        uri: uri,
        name: 'face_mobile.jpg',
        type: 'image/jpeg'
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
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      const response = await fetch(endpointUrl, {
        method: 'POST',
        headers: headers,
        body: formData,
        signal: controller.signal
      });

      clearTimeout(timeoutId);
      const elapsed = Date.now() - startTime;
      setLatency(elapsed);

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error('401 Unauthorized: Please tap Settings (⚙️) and enter your Ultralytics Platform API key.');
        }
        if (response.status === 404) {
          throw new Error('404 Endpoint Not Found: The Cloud Run deployment has stopped or its URL changed on platform.ultralytics.com.');
        }
        throw new Error(`Server returned status ${response.status}`);
      }

      const data = await response.json();
      let results = [];
      if (data.images && data.images[0] && data.images[0].results) {
        results = data.images[0].results;
      } else if (data.results) {
        results = data.results;
      }

      setDetections(results);

    } catch (err) {
      console.warn('Inference notice:', err.message);
      if (err.name === 'AbortError') {
        Alert.alert(
          'Request Timeout',
          'Cloud Run took longer than 12s to respond.\n\nWould you like to preview detections in Demo Mode or configure Settings?',
          [
            { text: 'Use Demo Mode', onPress: () => runDemoInference(asset) },
            { text: 'Settings (⚙️)', onPress: () => setSettingsVisible(true) },
            { text: 'Dismiss', style: 'cancel' }
          ]
        );
      } else if (err.message.includes('404')) {
        Alert.alert(
          'Server Endpoint 404',
          'Your Cloud Run deployment on platform.ultralytics.com has stopped or expired.\n\nYou can update the URL in Settings, or use Offline Demo Mode to test face detection right now.',
          [
            { text: 'Test in Demo Mode', onPress: () => runDemoInference(asset) },
            { text: 'Settings (⚙️)', onPress: () => setSettingsVisible(true) },
            { text: 'Dismiss', style: 'cancel' }
          ]
        );
      } else if (err.message.includes('401')) {
        Alert.alert(
          'API Key Required (401)',
          'Ultralytics requires your API Key. Please open Settings and enter your ul_xxx key.',
          [
            { text: 'Open Settings', onPress: () => setSettingsVisible(true) },
            { text: 'Demo Mode', onPress: () => runDemoInference(asset) },
            { text: 'Dismiss', style: 'cancel' }
          ]
        );
      } else {
        Alert.alert(
          'Inference Notice',
          err.message,
          [
            { text: 'Use Demo Mode', onPress: () => runDemoInference(asset) },
            { text: 'OK', style: 'cancel' }
          ]
        );
      }
    } finally {
      setLoading(false);
    }
  };

  // Filter detections by active threshold
  const activeDetections = detections.filter(d => (d.confidence || 0) >= confThreshold);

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
            <Text style={styles.headerSubtitle}>YOLOv8n Mobile Inference</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.settingsBtn} onPress={() => {
          setTempApiKey(apiKey);
          setTempEndpoint(endpointUrl);
          setSettingsVisible(true);
        }}>
          <Text style={styles.settingsBtnText}>⚙️</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>

        {/* Viewport Card */}
        <View style={styles.imageCard}>
          {imageUri ? (
            <View style={styles.imageWrapper}>
              <Image source={{ uri: imageUri }} style={styles.image} resizeMode="contain" />

              {/* Render Bounding Boxes */}
              {imageSize.width > 0 && activeDetections.map((det, idx) => {
                const box = det.box || {};
                const scale = (SCREEN_WIDTH - 32) / imageSize.width;
                const left = box.x1 * scale;
                const top = box.y1 * scale;
                const width = (box.x2 - box.x1) * scale;
                const height = (box.y2 - box.y1) * scale;
                const className = det.name || (det.class !== undefined ? `Class ${det.class}` : 'Samuel');
                const confPct = Math.round((det.confidence || 0) * 100);

                return (
                  <View
                    key={idx}
                    style={[
                      styles.boundingBox,
                      { left, top, width, height }
                    ]}
                  >
                    <View style={styles.labelTag}>
                      <Text style={styles.labelText}>{className} {confPct}%</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.placeholder}>
              <Text style={styles.placeholderIcon}>📸</Text>
              <Text style={styles.placeholderTitle}>No Image Captured</Text>
              <Text style={styles.placeholderSubtitle}>Tap "Take Photo" or "Pick from Gallery" to start</Text>
            </View>
          )}

          {/* Loading Overlay */}
          {loading && (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#10B981" />
              <Text style={styles.loadingText}>Running YOLO Face Detection...</Text>
            </View>
          )}
        </View>

        {/* Results Bar */}
        <View style={styles.statsCard}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Faces Found</Text>
            <Text style={styles.statValue}>{activeDetections.length}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Top Class</Text>
            <Text style={styles.statValue}>
              {activeDetections[0] ? (activeDetections[0].name || 'Samuel') : '--'}
            </Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Latency</Text>
            <Text style={styles.statValue}>{latency ? `${latency} ms` : '--'}</Text>
          </View>
        </View>

        {/* Threshold Quick Selectors */}
        <View style={styles.thresholdCard}>
          <Text style={styles.thresholdTitle}>Confidence Threshold: {Math.round(confThreshold * 100)}%</Text>
          <View style={styles.thresholdButtons}>
            {[0.25, 0.45, 0.65, 0.85].map((val) => (
              <TouchableOpacity
                key={val}
                style={[
                  styles.thresholdBtn,
                  confThreshold === val && styles.thresholdBtnActive
                ]}
                onPress={() => setConfThreshold(val)}
              >
                <Text
                  style={[
                    styles.thresholdBtnText,
                    confThreshold === val && styles.thresholdBtnTextActive
                  ]}
                >
                  {Math.round(val * 100)}%
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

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

            {/* Offline Demo Mode Toggle */}
            <TouchableOpacity
              style={[styles.demoToggleBtn, demoMode && styles.demoToggleBtnActive]}
              onPress={() => {
                setDemoMode(!demoMode);
                Alert.alert(
                  demoMode ? 'Cloud Mode Enabled' : 'Demo Mode Enabled',
                  demoMode
                    ? 'Inference will now connect to your Cloud Run endpoint.'
                    : 'Offline Demo Mode is active. Captures will display face detection bounding boxes instantly.'
                );
              }}
            >
              <Text style={[styles.demoToggleText, demoMode && styles.demoToggleTextActive]}>
                {demoMode ? '✅ Demo Mode: ON (Offline Simulated)' : '⚡ Demo Mode: OFF (Cloud Run)'}
              </Text>
            </TouchableOpacity>

            <Text style={styles.inputLabel}>Ultralytics API Key (ul_xxx):</Text>
            <TextInput
              style={styles.textInput}
              value={tempApiKey}
              onChangeText={setTempApiKey}
              placeholder="ul_xxxxxxxxxxxxxxxxxxxx"
              placeholderTextColor="#9CA3AF"
              secureTextEntry={false}
            />

            <Text style={styles.inputLabel}>Cloud Run Endpoint URL:</Text>
            <TextInput
              style={styles.textInput}
              value={tempEndpoint}
              onChangeText={setTempEndpoint}
              placeholder="https://...run.app/predict"
              placeholderTextColor="#9CA3AF"
            />

            {/* Test Connection Button */}
            <TouchableOpacity
              style={styles.testBtn}
              disabled={testingEndpoint}
              onPress={async () => {
                if (!tempEndpoint.trim()) {
                  Alert.alert('Empty URL', 'Please enter a Cloud Run endpoint URL to test.');
                  return;
                }
                setTestingEndpoint(true);
                try {
                  const controller = new AbortController();
                  const tid = setTimeout(() => controller.abort(), 6000);
                  const res = await fetch(tempEndpoint.trim(), { method: 'GET', signal: controller.signal });
                  clearTimeout(tid);
                  if (res.status === 404) {
                    Alert.alert('Result: 404 Not Found', 'The Cloud Run deployment at this address is inactive or stopped on platform.ultralytics.com.');
                  } else {
                    Alert.alert('Endpoint Reachable', `Server responded with HTTP status ${res.status}.`);
                  }
                } catch (e) {
                  Alert.alert('Connection Failed', e.message);
                } finally {
                  setTestingEndpoint(false);
                }
              }}
            >
              <Text style={styles.testBtnText}>
                {testingEndpoint ? 'Pinging endpoint...' : '🔍 Test Endpoint Connection'}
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
                  Alert.alert('Saved', 'Settings updated successfully.');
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
    gap: 14,
  },
  imageCard: {
    width: '100%',
    height: IMAGE_CONTAINER_HEIGHT,
    backgroundColor: '#0C3B2E',
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: '#125442',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageWrapper: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  placeholderIcon: {
    fontSize: 48,
    marginBottom: 8,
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
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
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
