import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

interface QrScannerProps {
  onScan: (rawValue: string) => void;
  disabled?: boolean;
  buttonLabel?: string;
  stopLabel?: string;
  helperText?: string;
}

/**
 * Cross-browser webcam QR scanner. Uses native BarcodeDetector when available
 * and falls back to canvas + jsQR on desktop browsers (such as Coc Coc, Windows Chrome, Firefox).
 */
export default function QrScanner({
  onScan,
  disabled = false,
  buttonLabel = "Quét QR bằng camera",
  stopLabel = "Đóng camera",
  helperText,
}: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");

  useEffect(() => {
    if (!scanning) return undefined;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let noCodeTimer: number | undefined;
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });

    async function refreshCameras() {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) {
          setCameras(devices.filter((device) => device.kind === "videoinput"));
        }
      } catch {
        // Ignore device enumeration errors; stream already started.
      }
    }

    async function startScanner() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setScanError(
          "Trình duyệt không hỗ trợ mở webcam (cần truy cập qua HTTPS hoặc localhost và cấp quyền camera).",
        );
        setScanning(false);
        return;
      }

      try {
        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId } }
          : { facingMode: { ideal: "environment" } };

        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
        });
        if (cancelled || !video) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        await video.play();
        await refreshCameras();
        noCodeTimer = window.setTimeout(() => {
          if (cancelled) return;
          setScanError("Không đọc được mã QR sau 15 giây. Hãy căn lại mã trong khung hình hoặc nhập mã check-in thủ công.");
          setScanning(false);
        }, 15000);

        const BarcodeDetectorCtor = (
          globalThis as unknown as {
            BarcodeDetector?: new (opts?: { formats?: string[] }) => {
              detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
            };
          }
        ).BarcodeDetector;
        const detector = BarcodeDetectorCtor
          ? new BarcodeDetectorCtor({ formats: ["qr_code"] })
          : null;

        async function detectFrame() {
          if (cancelled || !video) return;
          try {
            let detectedValue: string | null = null;
            if (detector) {
              const codes = await detector.detect(video);
              if (codes.length > 0 && codes[0].rawValue) {
                detectedValue = codes[0].rawValue;
              }
            }
            if (!detectedValue && context && video.videoWidth > 0 && video.videoHeight > 0) {
              if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
              }
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                inversionAttempts: "attemptBoth",
              });
              if (decoded?.data) {
                detectedValue = decoded.data;
              }
            }

            if (detectedValue) {
              if (noCodeTimer !== undefined) window.clearTimeout(noCodeTimer);
              setScanError("");
              setScanning(false);
              onScanRef.current(detectedValue);
              return;
            }
            timer = window.setTimeout(detectFrame, 250);
          } catch (scanFailure) {
            const message =
              scanFailure instanceof Error ? scanFailure.message : "Lỗi không xác định";
            setScanError(`Không thể quét mã QR: ${message}`);
            setScanning(false);
          }
        }

        detectFrame();
      } catch (cameraError) {
        const message =
          cameraError instanceof Error ? cameraError.message : "Không thể truy cập camera";
        setScanError(`Không mở được camera: ${message}`);
        setScanning(false);
      }
    }

    startScanner();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      if (noCodeTimer !== undefined) window.clearTimeout(noCodeTimer);
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
  }, [scanning, selectedDeviceId]);

  return (
    <div className="qr-scanner-box">
      <div className="qr-scanner-controls">
        {!scanning ? (
          <button
            className="button button--secondary"
            disabled={disabled}
            onClick={() => {
              setScanError("");
              setScanning(true);
            }}
            type="button"
          >
            {buttonLabel}
          </button>
        ) : (
          <button
            className="button button--quiet"
            onClick={() => setScanning(false)}
            type="button"
          >
            {stopLabel}
          </button>
        )}
        {scanning && cameras.length > 1 && (
          <label className="qr-camera-select">
            <span>Chọn camera</span>
            <select
              onChange={(event) => setSelectedDeviceId(event.target.value)}
              value={selectedDeviceId}
            >
              <option value="">Camera mặc định</option>
              {cameras.map((cam, index) => (
                <option key={cam.deviceId} value={cam.deviceId}>
                  {cam.label || `Camera ${index + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {helperText && <p className="qr-scanner-help">{helperText}</p>}
      {scanning && (
        <video
          aria-label="Khung hình quét mã QR"
          autoPlay
          className="qr-camera"
          muted
          playsInline
          ref={videoRef}
        />
      )}
      {scanError && (
        <p className="feedback feedback--warning" role="status">
          {scanError}
        </p>
      )}
    </div>
  );
}
