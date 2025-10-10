import { connectDb } from "./connection.js";
import { registerSong, storeFingerprints, getAllSongs } from "./index.js";

await connectDb();

// Register a test song
const song = await registerSong("Numb", "Linkin Park", "abcd1234");

// Store fingerprints
await storeFingerprints(song._id, [
  { anchorTimeMs: 100 },
  { anchorTimeMs: 200 },
  { anchorTimeMs: 350 },
]);

console.log("✅ Added song + fingerprints");

// List all songs
console.log(await getAllSongs());