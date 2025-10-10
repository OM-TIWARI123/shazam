import express from 'express'


const router = express.Router();
router.post("/add",addSong);

export default router;