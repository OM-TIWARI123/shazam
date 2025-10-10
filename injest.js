// ingest.js
const fs = require('fs');
const path = require('path');
const core = require('./shazam-core');

async function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function ingestFolder(songsDir = 'songs') {
  await ensureDir('tmp');
  await ensureDir('db');

  const files = fs.readdirSync(songsDir).filter(f => /\.(mp3|wav|m4a|flac)$/i.test(f));
  const fingerprintsDB = {}; // address -> [{ songID, anchorTimeMs }]
  const songsMeta = {}; // songID -> { title, artist, file }

  let nextSongID = 1;

  for (const file of files) {
    const inputPath = path.join(songsDir, file);
    const tmpWav = path.join('tmp', `${path.basename(file, path.extname(file))}.wav`);
    console.log('Converting:', inputPath);
    core.convertToWav(inputPath, tmpWav, 22050);

    console.log('Decoding WAV:', tmpWav);
    const { sampleRate, samples } = await core.readWavFile(tmpWav);
    const audioDuration = samples.length / sampleRate;
    console.log('Duration (s):', audioDuration);

    console.log('Building spectrogram...');
    const { spectrogram } = core.spectrogram(samples, sampleRate);
    const peaks = core.extractPeaks(spectrogram, audioDuration);
    const songID = nextSongID++;

    // you can set title/artist heuristics from filename, here simple
    const title = path.basename(file, path.extname(file));
    const artist = 'unknown';

    songsMeta[songID] = { title, artist, file: inputPath };

    console.log('Fingerprinting...');
    const fps = core.fingerprint(peaks, songID);

    // merge into global fingerprintsDB
    for (const address of Object.keys(fps)) {
      if (!fingerprintsDB[address]) fingerprintsDB[address] = [];
      fingerprintsDB[address].push(...fps[address]);
    }

    // cleanup temp wav
    try { fs.unlinkSync(tmpWav); } catch (e) { /* ignore */ }

    console.log(`Done: ${title} (id=${songID}) fingerprints: ${Object.keys(fps).length}`);
  }

  // save DBs
  fs.writeFileSync('db/fingerprints.json', JSON.stringify(fingerprintsDB));
  fs.writeFileSync('db/songs.json', JSON.stringify(songsMeta, null, 2));
  console.log('Ingest complete. DB written to db/*.json');
}

ingestFolder().catch(err => { console.error('Ingest error:', err); process.exit(1); });
0.  