import mongoose  from "mongoose";


const songSchema   = new mongoose.Schema({
    title:{type:String,required:true},
    artist:{type:String,required:true},
    youtubeId:{type:String},
    duration:{type:Number},
    filePath:{type:String},
    createdAt:{type:Date,default:Date.now}
})

export const Song = mongoose.model("Song",songSchema);