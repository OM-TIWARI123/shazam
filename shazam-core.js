// shazam-core.js
const fs = require('fs');
const { execFileSync } = require('child_process');
const WavDecoder = require('wav-decoder');
const FFT = require('fft-js').fft;

const DSP_RATIO = 4;
const FREQ_BIN_SIZE = 1024;
const HOP_SIZE = FREQ_BIN_SIZE / 32;
const MAX_FREQ = 5000; // kept for reference, we use simple lowpass later

// ---------- convert MP3 (or any input) to a mono WAV at 22050Hz ----------
function convertToWav(inputPath, outPath, sampleRate = 22050) {
  // Uses ffmpeg installed on the system
  // -y overwrite, -ac 1 mono, -ar sample rate
  execFileSync('ffmpeg', ['-y', '-i', inputPath, '-ac', '1', '-ar', String(sampleRate), outPath], { stdio: 'ignore' });
}

// ---------- read wav file and return { sampleRate, samples: Float64Array } ----------
async function readWavFile(wavPath) {
  const buffer = fs.readFileSync(wavPath);
  const audioData = await WavDecoder.decode(buffer); // returns sampleRate, channelData[]
  const sampleRate = audioData.sampleRate;
  const channel0 = audioData.channelData[0]; // Float32Array
  // convert Float32 -> plain array of numbers
  const samples = Array.from(channel0).map(x => Number(x));
  return { sampleRate, samples };
}

// ---------- simple first-order low-pass filter ----------
function lowPassFilter(samples, cutoffFreq, sampleRate) {
  const rc = 1.0 / (2 * Math.PI * cutoffFreq);
  const dt = 1.0 / sampleRate;
  const alpha = dt / (rc + dt);
  const out = new Array(samples.length);
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = (i === 0) ? alpha * x : alpha * x + (1 - alpha) * prev;
    out[i] = y;
    prev = y;
  }
  return out;
}

// ---------- downsample by averaging blocks ----------
function downsample(input, originalRate, targetRate) {
  if (targetRate <= 0 || originalRate <= 0) throw new Error('sample rates must be positive');
  if (targetRate > originalRate) throw new Error('target sample rate must be <= original sample rate');

  const ratio = Math.floor(originalRate / targetRate);
  if (ratio <= 0) throw new Error('invalid ratio');

  const resampled = [];
  for (let i = 0; i < input.length; i += ratio) {
    const end = Math.min(i + ratio, input.length);
    let sum = 0;
    for (let j = i; j < end; j++) sum += input[j];
    resampled.push(sum / (end - i));
  }
  return resampled;
}

// ---------- produce spectrogram (array of windows x freq bins) ----------
function spectrogram(samples, sampleRate) {
  // 1) lowpass (helps remove super-high content)
  const filtered = lowPassFilter(samples, MAX_FREQ, sampleRate);

  // 2) downsample by DSP_RATIO
  const targetSampleRate = Math.floor(sampleRate / DSP_RATIO);
  const down = downsample(filtered, sampleRate, targetSampleRate);

  const numWindows = Math.floor(down.length / (FREQ_BIN_SIZE - HOP_SIZE));
  const spec = new Array(numWindows);

  // precompute Hamming window
  const window = new Array(FREQ_BIN_SIZE);
  for (let i = 0; i < FREQ_BIN_SIZE; i++) {
    window[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FREQ_BIN_SIZE - 1));
  }

  for (let i = 0; i < numWindows; i++) {
    const start = i * HOP_SIZE;
    const segment = down.slice(start, start + FREQ_BIN_SIZE);
    // pad zeros if needed
    const bin = new Array(FREQ_BIN_SIZE).fill(0);
    for (let j = 0; j < segment.length; j++) bin[j] = segment[j] * window[j];
    // FFT: returns array of [real, imag] pairs
    const phasors = FFT(bin);
    // keep only positive-frequency half (0 .. N/2 - 1)
    spec[i] = phasors.slice(0, FREQ_BIN_SIZE / 2);
  }

  // also return sampleRate used after downsampling so caller can compute time bins
  return { spectrogram: spec, sampleRate: Math.floor(sampleRate / DSP_RATIO) };
}

// ---------- Extract peaks from spectrogram
// Returns peaks as array of { time (seconds), freqIdx (bin index) }
function extractPeaks(spectrogramMatrix, audioDuration) {
  if (!spectrogramMatrix || spectrogramMatrix.length === 0) return [];

  // same bands as Go code
  const bands = [
    { min: 0, max: 10 },
    { min: 10, max: 20 },
    { min: 20, max: 40 },
    { min: 40, max: 80 },
    { min: 80, max: 160 },
    { min: 160, max: 512 }
  ];

  const peaks = [];
  const numBins = spectrogramMatrix[0].length; // expected to be 512
  const binDuration = audioDuration / spectrogramMatrix.length;

  spectrogramMatrix.forEach((bin, binIdx) => {
    const maxMags = [];
    const maxFreqs = [];
    const freqIndices = [];

    // for each band find the max magnitude and its index
    for (const band of bands) {
      let maxMag = 0;
      let maxFreqIdx = band.min;
      let maxFreqValue = [0, 0];
      for (let k = band.min; k < Math.min(band.max, bin.length); k++) {
        const [re, im] = bin[k];
        const mag = Math.hypot(re, im);
        if (mag > maxMag) {
          maxMag = mag;
          maxFreqIdx = k;
          maxFreqValue = [re, im];
        }
      }
      maxMags.push(maxMag);
      maxFreqs.push(maxFreqValue);
      freqIndices.push(maxFreqIdx);
    }

    // average magnitude across bands
    const sum = maxMags.reduce((a, b) => a + b, 0);
    const avg = sum / maxMags.length;

    // keep peaks that are above average
    for (let i = 0; i < maxMags.length; i++) {
      if (maxMags[i] > avg) {
        // approximate a peak time inside bin
        const peakTimeInBin = (freqIndices[i] * binDuration) / numBins;
        const peakTime = binIdx * binDuration + peakTimeInBin;
        peaks.push({ time: peakTime, freqIdx: freqIndices[i] });
      }
    }
  });

  return peaks;
}

// ---------- Fingerprinting
// We'll use a string key "anchor_freq|target_freq|deltaMs" to avoid JS bitwise limitations
const TARGET_ZONE_SIZE = 5;
function fingerprint(peaks, songID) {
  const fps = {}; // address -> [{ songID, anchorTimeMs }]
  for (let i = 0; i < peaks.length; i++) {
    const anchor = peaks[i];
    for (let j = i + 1; j < peaks.length && j <= i + TARGET_ZONE_SIZE; j++) {
      const target = peaks[j];
      const deltaMs = Math.max(0, Math.floor((target.time - anchor.time) * 1000));
      const address = `${anchor.freqIdx}|${target.freqIdx}|${deltaMs}`;
      if (!fps[address]) fps[address] = [];
      fps[address].push({ songID, anchorTimeMs: Math.floor(anchor.time * 1000) });
    }
  }
  return fps;
}

module.exports = {
  convertToWav,
  readWavFile,
  spectrogram,
  extractPeaks,
  fingerprint
};
