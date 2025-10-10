import { Song } from "./songModel.js";
import { Fingerprint } from "./fingerPrintModel.js";

export async function registerSong(title,artist,youtubeId){
    const song = new Song({title,artist,youtubeId});
    await song.save();
    return song
}

export async function storeFingerprints(songId,fingerprints) {
    const docs = fingerprints.map(fp=>({
        anchorTimeMs:fp.anchorTimeMs,
        songId,
    }));
    await Fingerprint.insertMany(docs);
    return true;
}

export async function getFingerprintsBySong(songId){
    return await Fingerprint.find({songId});
}

export async function getSongByID(id) {
    return await Song.findById(id)
}

export async function deleteSongById(id) {
    await Fingerprint.deleteMany({songId:id});
    await Song.findByIdAndDelete(id);
    return true;
}

export async function getAllSongs() {
    return await Song.find();
}