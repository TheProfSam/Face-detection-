# Samuel Face AI — Mobile Application

A mobile-first, camera-integrated Progressive Web Application (PWA) designed for running real-time YOLO face detection and recognition inference directly from mobile devices.

---

## Features

- **Live Camera Integration:** Access front (selfie) or rear cameras with one-tap flip camera toggle (`facingMode: user / environment`).
- **Snap & Detect:** One-touch frame capture and direct inference request to Google Cloud Run.
- **Photo Gallery Upload:** Pick any photo from your phone's photo library.
- **Live Bounding Box HUD:** Renders face bounding boxes with class labels (`Samuel`) and confidence tags directly over the image.
- **Dynamic Mobile Confidence Slider:** Adjust threshold from 10% to 95% on the fly.
- **PWA Ready:** Includes `manifest.json` and iOS/Android meta tags so it can be installed as a standalone app on your home screen.

---

## How to Run on Your Computer / Mobile Device

### 1. Run Locally
Open a terminal in this folder:
```bash
cd "C:\Users\PROF SAM\Desktop\academics\L400 1st Semester\AI\Interrim Assignment\Mobile"
python -m http.server 8080
```

### 2. View on Your Phone
Make sure your phone and computer are on the same Wi-Fi network:
1. Find your computer's local IP address (run `ipconfig` in cmd/PowerShell, look for IPv4 e.g. `192.168.x.x`).
2. Open Chrome or Safari on your phone and navigate to:
   ```text
   http://YOUR_COMPUTER_IP:8080
   ```
3. Tap **"Add to Home Screen"** to install it as an app icon!
