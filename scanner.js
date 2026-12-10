function bookBarcode(value) {
  if (!/^97[89]\d{10}$/.test(value)) return false;
  return [...value].reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}

async function nativeReader() {
  const Detector = globalThis.BarcodeDetector;
  if (!Detector) return null;
  try {
    if (Detector.getSupportedFormats && !(await Detector.getSupportedFormats()).includes('ean_13')) return null;
    return new Detector({ formats: ['ean_13'] });
  } catch {
    return null;
  }
}

async function frameReader() {
  const { decodeFrame } = await import('./vendor/ean13.js?v=20261211');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Kamera görüntüsü okunamadı. ISBN’yi elle girebilirsin.');
  return video => {
    const width = Math.min(1280, video.videoWidth);
    const ratio = width / video.videoWidth;
    // Scan the center strip at camera resolution to retain narrow bars.
    const height = Math.max(1, Math.round(video.videoHeight * ratio / 3));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.drawImage(video, 0, video.videoHeight / 3, video.videoWidth, video.videoHeight / 3,
      0, 0, width, height);
    return decodeFrame(ctx.getImageData(0, 0, width, height));
  };
}

export async function startIsbnScanner(video, onIsbn, signal) {
  if (signal.aborted) return;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Bu tarayıcı kameraya erişemiyor. ISBN’yi elle girebilirsin.');
  let stream;
  function release() {
    if (!stream) return;
    stream.getTracks().forEach(track => track.stop());
    if (video.srcObject === stream) video.srcObject = null;
    stream = null;
  }
  signal.addEventListener('abort', release, { once: true });
  let found;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    if (signal.aborted) return;
    video.playsInline = true;
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    let detector = await nativeReader();
    let decode;
    while (!signal.aborted) {
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        if (detector) {
          try {
            found = (await detector.detect(video)).map(item => item.rawValue).find(bookBarcode);
          } catch {
            detector = null;
          }
        }
        if (!detector && !signal.aborted) {
          decode ??= await frameReader();
          if (signal.aborted) return;
          const value = decode(video);
          if (bookBarcode(value)) found = value;
        }
        if (found) break;
      }
      if (!signal.aborted && stream.getVideoTracks().every(track => track.readyState === 'ended')) {
        throw new Error('Kamera bağlantısı kesildi. Tekrar tarayabilir veya ISBN’yi elle girebilirsin.');
      }
      await new Promise(resolve => setTimeout(resolve, 140));
    }
  } catch (error) {
    if (signal.aborted) return;
    if (error.name === 'NotAllowedError') throw new Error('Kamera izni verilmedi. İzin verebilir veya ISBN’yi elle girebilirsin.');
    if (error.name === 'NotFoundError') throw new Error('Kamera bulunamadı. ISBN’yi elle girebilirsin.');
    throw error;
  } finally {
    signal.removeEventListener('abort', release);
    release();
  }
  if (found && !signal.aborted) await onIsbn(found);
}
