import { downloadSongFromSpotify } from "../services/spotifyService.js";
import { generateFingerprints } from "../services/fingerprintService.js";
import { Song } from "../db/songModel.js";
import { Fingerprint } from "../db/fingerprintModel.js";


export const addSng = async (req,res)=>{
    try{
        const {link} =req.body;

        if(!link) return res.status(400).json({message:"Spotify link required"});

        const {title,artist,duration,filePath} = await downloadSongFromSpotify(link);
        const newSong = await Song.create({title,artist,duration,filePath});

        const fingerprints = await generateFingerprints(filePath,newSong._id);
        await Fingerprint.insertMany(fingerprints)
         res.status(201).json({
        message: `✅ Song '${title}' added successfully.`,
        song: newSong,
        fingerprintsCount: fingerprints.length,
        });
    }catch(err){
        console.log(err);
        res.status(500).json({mesage:"error adding song", error:err.message});
    }
}