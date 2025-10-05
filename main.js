// main.js
const fs = require('fs');
const path = require('path');
const core = require('./shazam-core');
const mic = require('node-microphone');
const wavWriter = require('wav').FileWriter;

const FINGERPRINT_DB = 'db/fingerprints.json';
const SONGS_DB = 'db/songs.json';
const TEMP_REC = 'tmp/rec.wav';

// load DBs
function loadDBs() {
  if (!fs.existsSync(FINGERPRINT_DB) || !fs.existsSync(SONGS_DB)) {
    throw new Error('DB not found. Run ingest.js first.');
  }
  const fingerprints = JSON.parse(fs.readFileSync(FINGERPRINT_DB));
  const songs = JSON.parse(fs.readFileSync(SONGS_DB));
  return { fingerprints, songs };
}

// take sample file -> produce sample fingerprint map address->anchorTimeMs
async function fingerprintFile(filePath) {
  // convert if not wav
  const tmpWav = path.join('tmp', `sample_${Date.now()}.wav`);
  core.convertToWav(filePath, tmpWav, 22050);
  const { sampleRate, samples } = await core.readWavFile(tmpWav);
  const audioDuration = samples.length / sampleRate;
  const { spectrogram } = core.spectrogram(samples, sampleRate);
  const peaks = core.extractPeaks(spectrogram, audioDuration);
  const fps = core.fingerprint(peaks, 0); // songID unused for sample
  // sample map: address -> anchorTimeMs (take first)
  const sampleMap = {};
  for (const a of Object.keys(fps)) {
    if (fps[a].length > 0) sampleMap[a] = fps[a][0].anchorTimeMs;
  }
  try { fs.unlinkSync(tmpWav); } catch (e) {}
  return sampleMap;
}

// scoring (similar logic to Go): for each candidate song, collect pairs and compute relative timing score
function scoreMatches(sampleMap, dbFingerprints) {
  // matches[songID] = array of [sampleAnchor, dbAnchor]
  const matches = {};
  for (const address of Object.keys(sampleMap)) {
    const sampleAnchor = sampleMap[address];
    const dbCouples = dbFingerprints[address];
    if (!dbCouples) continue;
    for (const c of dbCouples) {
      const sid = String(c.songID);
      if (!matches[sid]) matches[sid] = [];
      matches[sid].push([sampleAnchor, c.anchorTimeMs]);
    }
  }

  // compare relative timing
  const scores = {};
  for (const sid of Object.keys(matches)) {
    const pairs = matches[sid];
    let count = 0;
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const sampleDiff = Math.abs(pairs[i][0] - pairs[j][0]);
        const dbDiff = Math.abs(pairs[i][1] - pairs[j][1]);
        if (Math.abs(sampleDiff - dbDiff) < 100) count++;
      }
    }
    scores[sid] = count;
  }
  // return sorted list
  return Object.entries(scores)
    .map(([songID, score]) => ({ songID, score }))
    .sort((a, b) => b.score - a.score);
}

// recognize path
async function recognizeFile(filePath) {
  const { fingerprints, songs } = loadDBs();
  const sampleMap = await fingerprintFile(filePath);
  const ranked = scoreMatches(sampleMap, fingerprints);
  if (ranked.length === 0) {
    console.log('No matches found.');
    return;
  }
  // print top 3
  console.log('Top matches:');
  for (let i = 0; i < Math.min(3, ranked.length); i++) {
    const r = ranked[i];
    const meta = songs[r.songID] || { title: 'unknown', artist: 'unknown' };
    console.log(`#${i+1}: ${meta.title} by ${meta.artist} (songID=${r.songID}) score=${r.score}`);
  }
}

// record from mic for <durationSec> and write tmp/rec.wav then call recognizeFile
function recordAndRecognize(durationSec = 5) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync('tmp')) {
      fs.mkdirSync('tmp', { recursive: true });
    }

    const writer = new wavWriter(TEMP_REC, { 
      sampleRate: 22050, 
      channels: 1,
      bitDepth: 16 
    });

    const microphone = new mic({
      rate: 22050,
      channels: 1,
      bitwidth: 16,
      encoding: 'signed-integer',
    });

    const stream = microphone.startRecording();
    
    stream.on('error', (err) => {
      console.error('Recording error:', err);
      microphone.stopRecording();
      writer.end();
      reject(err);
    });

    stream.pipe(writer);

    console.log(`Recording ${durationSec}s... press Ctrl+C to abort`);
    
    setTimeout(() => {
      microphone.stopRecording();
      stream.unpipe(writer);
      writer.end();
      
      setTimeout(async () => {
        try {
          if (fs.existsSync(TEMP_REC)) {
            await recognizeFile(TEMP_REC);
          } else {
            console.log('No recording file created.');
          }
          try { fs.unlinkSync(TEMP_REC); } catch (e) {}
          resolve();
        } catch (err) {
          reject(err);
        }
      }, 500);
    }, durationSec * 1000);
  });
}

// CLI
(async () => {
  const args = process.argv.slice(2);
  const cmd = args[0];
  try {
    if (cmd === 'file') {
      const filePath = args[1];
      if (!filePath) return console.log('Usage: node main.js file <path>');
      await recognizeFile(filePath);
    } else if (cmd === 'record') {
      const dur = Number(args[1] || 5);
      await recordAndRecognize(dur);
    } else {
      console.log('Usage:');
      console.log('  node main.js file <path-to-audio>');
      console.log('  node main.js record <seconds>');
    }
  } catch (err) {
    console.error('Error:', err);
  }
})();
