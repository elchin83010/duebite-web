import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Modal } from '../../components/Modal';
import type { Translator } from '../../i18n/locale';

interface BarcodeScannerModalProps {
  t: Translator;
  onDismiss: () => void;
  onDetected: (barcode: string) => void;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  t,
  onDismiss,
  onDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const detectedRef = useRef(false);

  const [manualCode, setManualCode] = useState('');
  const [cameraStatus, setCameraStatus] = useState<'starting' | 'active' | 'denied' | 'insecure'>(
    'starting',
  );

  const stopCamera = () => {
    try {
      controlsRef.current?.stop();
    } catch {
      // Ignore cleanup errors
    }
    controlsRef.current = null;

    const video = videoRef.current;
    if (video && video.srcObject) {
      const stream = video.srcObject as MediaStream;
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      video.srcObject = null;
    }
  };

  useEffect(() => {
    let cancelled = false;
    detectedRef.current = false;

    const startScanner = async () => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        setCameraStatus('insecure');
        return;
      }
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraStatus('denied');
        return;
      }
      const videoEl = videoRef.current;
      if (!videoEl) return;

      // Ensure iOS Safari inline playback attribute is set directly on DOM node.
      videoEl.setAttribute('playsinline', 'true');
      videoEl.setAttribute('webkit-playsinline', 'true');

      try {
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
          BarcodeFormat.QR_CODE,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 200,
          delayBetweenScanSuccess: 500,
        });

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          videoEl,
          (result) => {
            if (cancelled || detectedRef.current || !result) return;
            const raw = result.getText().trim();
            if (!raw) return;
            detectedRef.current = true;
            stopCamera();
            onDetected(raw);
          },
        );

        if (cancelled) {
          controls.stop();
          stopCamera();
          return;
        }
        controlsRef.current = controls;
        setCameraStatus('active');
      } catch {
        if (!cancelled) {
          setCameraStatus('denied');
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [onDetected]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    detectedRef.current = true;
    stopCamera();
    onDetected(clean);
  };

  return (
    <Modal
      title={t('barcode_scanner_title')}
      onDismiss={() => {
        stopCamera();
        onDismiss();
      }}
      actions={
        <button
          type="button"
          className="btn btn-text"
          onClick={() => {
            stopCamera();
            onDismiss();
          }}
        >
          {t('btn_cancel')}
        </button>
      }
    >
      <div className="muted text-sm">{t('barcode_scanner_hint')}</div>

      {(cameraStatus === 'starting' || cameraStatus === 'active') && (
        <div className="scanner-viewport">
          <video
            ref={videoRef}
            className="scanner-video"
            muted
            autoPlay
            playsInline
          />
          <div className="scanner-reticle" />
          {cameraStatus === 'starting' && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                backgroundColor: 'rgba(0,0,0,0.55)',
                color: '#fff',
                fontSize: '0.88rem',
              }}
            >
              <span className="spinner" />
              <span>{t('barcode_camera_starting')}</span>
            </div>
          )}
        </div>
      )}

      {cameraStatus === 'insecure' && (
        <div className="banner-warning">{t('barcode_camera_https_note')}</div>
      )}
      {cameraStatus === 'denied' && (
        <div className="banner-warning">{t('barcode_camera_denied')}</div>
      )}

      <form className="stack-sm" onSubmit={handleManualSubmit}>
        <label className="field">
          <span className="field-label">{t('barcode_manual_label')}</span>
          <div className="row">
            <div className="field-input-wrap" style={{ flex: 1 }}>
              <input
                type="text"
                inputMode="numeric"
                className="field-input"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={t('barcode_manual_placeholder')}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!manualCode.trim()}
            >
              {t('barcode_manual_submit')}
            </button>
          </div>
        </label>
      </form>
    </Modal>
  );
};
