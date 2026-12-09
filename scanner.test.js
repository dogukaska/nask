import test from 'node:test';
import assert from 'node:assert/strict';
import { startIsbnScanner } from './scanner.js';
import { decodeFrame } from './vendor/ean13.js';

test('camera fallback decodes EAN-13 bars in both directions', () => {
  // ReportLab EAN-13 encoding of ISBN 9789750822612, including quiet zones.
  const bars = '00000000000010101110110001001001011101110110111001000110101010100100011011001101100101000011001101101100101000000000000';
  const width = bars.length * 3;
  const height = 32;
  for (const pattern of [bars, [...bars].reverse().join('')]) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      const bar = pattern[Math.floor((i / 4 % width) / 3)] === '1';
      data.fill(bar ? 25 : 210, i, i + 3);
      data[i + 3] = 255;
    }
    assert.equal(decodeFrame({ data, width, height }), '9789750822612');
  }
});

test('scanner ignores non-book EAN and invalid checksum and releases camera before adding', async t => {
  const track = { stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const video = { videoHeight: 480, videoWidth: 640, readyState: 2, play: async () => {} };
  const deviceDescriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  const detectorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'BarcodeDetector');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => stream } });
  Object.defineProperty(globalThis, 'BarcodeDetector', { configurable: true, value: class {
    async detect() { return ['4006381333931', '9789750822613', '9789750822612'].map(rawValue => ({ rawValue })); }
  } });
  t.after(() => {
    if (deviceDescriptor) Object.defineProperty(navigator, 'mediaDevices', deviceDescriptor);
    else delete navigator.mediaDevices;
    if (detectorDescriptor) Object.defineProperty(globalThis, 'BarcodeDetector', detectorDescriptor);
    else delete globalThis.BarcodeDetector;
  });
  const found = [];
  await startIsbnScanner(video, value => {
    assert.equal(track.stop.mock.callCount(), 1);
    assert.equal(video.srcObject, null);
    found.push(value);
  }, new AbortController().signal);
  assert.deepEqual(found, ['9789750822612']);
});
