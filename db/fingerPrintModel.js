import mongoose  from "mongoose";


const fingerPrintSchema = new mongoose.Schema({
    hash: {type:String,required:true},
    anchorTimeMs:{type:Number,required:true},
    songId:{type:mongoose.Schema.Types.ObjectId,ref:"Song",required:true},

})

export const Fingerprint = mongoose.model("Fingerprint",fingerPrintSchema);