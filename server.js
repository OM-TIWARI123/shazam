import express from "express"
import bodyParser from "body-parser"
import { connectDb } from "./db/connection.js"
import songRoutes from "./routes/songRoutes.js"

const app = express();
app.use(express.json())

connectDb()

app.use("/api/songs",songRoutes);

const port = 5000;

app.listen(port,()=>console.log('server running'))


