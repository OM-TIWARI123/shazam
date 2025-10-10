import mongoose  from "mongoose";



export const connectDb = async()=> {
  try{
    const uri = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/shazamDB";
    await mongoose.connect(uri, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    console.log("connecto to db")
  }catch(e){
    console.log("error",e)
  }

}

