import io
import time
import os
from flask import Flask, request, jsonify
from flask_cors import CORS
from PIL import Image

app = Flask(__name__)
CORS(app)

MODEL_PATH = os.path.join(os.path.dirname(__file__), "samuel.pt")
model = None

def get_model():
    global model
    if model is None:
        from ultralytics import YOLO
        print(f"Loading custom YOLO weights from {MODEL_PATH}...")
        model = YOLO(MODEL_PATH)
        print(f"Loaded successfully! Model classes: {model.names}")
    return model

@app.route("/", methods=["GET"])
def health():
    m = get_model()
    return jsonify({
        "status": "online",
        "model": "YOLOv8n-Samuel",
        "classes": m.names if m else {}
    })

@app.route("/predict", methods=["POST"])
def predict():
    start_time = time.time()
    
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded in 'file' form field"}), 400
    
    file = request.files["file"]
    conf = float(request.form.get("conf", 0.25))
    
    img = Image.open(file.stream).convert("RGB")
    orig_w, orig_h = img.size
    
    m = get_model()
    results = m.predict(img, conf=conf, verbose=False)
    
    detections = []
    for r in results:
        boxes = r.boxes
        for box in boxes:
            xyxy = box.xyxy[0].tolist()
            c = float(box.conf[0])
            cls_id = int(box.cls[0])
            name = m.names.get(cls_id, "Samuel")
            
            detections.append({
                "name": name,
                "class": cls_id,
                "confidence": round(c, 4),
                "box": {
                    "x1": round(xyxy[0], 2),
                    "y1": round(xyxy[1], 2),
                    "x2": round(xyxy[2], 2),
                    "y2": round(xyxy[3], 2)
                }
            })
            
    latency_ms = round((time.time() - start_time) * 1000)
    
    return jsonify({
        "results": detections,
        "images": [{"results": detections}],
        "speed": {"inference": latency_ms},
        "image_size": {"width": orig_w, "height": orig_h}
    })

if __name__ == "__main__":
    print("Serving YOLO Face Detection on http://0.0.0.0:5000/predict")
    app.run(host="0.0.0.0", port=5000, debug=False)
