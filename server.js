import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { fal } from "@fal-ai/client";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 3000);
fal.config({ credentials: process.env.FAL_KEY || "" });

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
    imgSrc: ["'self'", "data:", "blob:", "https:"],
    mediaSrc: ["'self'", "blob:", "https:"],
    connectSrc: ["'self'", "https://*.fal.media", "https://fal.run", "https://queue.fal.run"]
  }}
}));
app.use(express.json({limit:"1mb"}));
app.use("/api", rateLimit({windowMs:60000, limit:12, standardHeaders:"draft-7", legacyHeaders:false}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {fileSize: 10 * 1024 * 1024},
  fileFilter: (_req, file, cb) => {
    const ok = ["image/jpeg","image/png","image/webp"].includes(file.mimetype);
    cb(ok ? null : new Error("Поддерживаются JPG, PNG и WebP."), ok);
  }
});
function promptError(prompt) {
  if (typeof prompt !== "string" || !prompt.trim()) return "Напишите описание результата.";
  if (prompt.length > 1800) return "Описание слишком длинное (максимум 1800 символов).";
  return null;
}
function ready(res) {
  if (!process.env.FAL_KEY) {
    res.status(503).json({error:"Добавьте FAL_KEY в переменные окружения сервера."});
    return false;
  }
  return true;
}

app.post("/api/generate-image", async (req,res) => {
  try {
    if (!ready(res)) return;
    const {prompt} = req.body || {};
    const error = promptError(prompt);
    if (error) return res.status(400).json({error});
    const result = await fal.subscribe("wan/v2.6/text-to-image", {
      input: {prompt:prompt.trim(), image_size:"portrait_4_3", max_images:1, enable_safety_checker:true}
    });
    const url = result?.data?.images?.[0]?.url;
    if (!url) throw new Error("Сервис не вернул изображение.");
    res.json({url,type:"image"});
  } catch(e) {
    console.error("image generation:",e);
    res.status(500).json({error:e?.message || "Не удалось создать изображение."});
  }
});

app.post("/api/animate", upload.single("photo"), async (req,res) => {
  try {
    if (!ready(res)) return;
    if (!req.file) return res.status(400).json({error:"Загрузите фотографию."});
    const prompt = req.body.prompt || "Мягкое естественное движение, плавная камера, сохранить композицию.";
    const error = promptError(prompt);
    if (error) return res.status(400).json({error});
    const duration = ["5","10","15"].includes(req.body.duration) ? req.body.duration : "5";
    const file = new File([req.file.buffer], req.file.originalname || "photo", {type:req.file.mimetype});
    const imageUrl = await fal.storage.upload(file);
    const result = await fal.subscribe("wan/v2.6/image-to-video", {
      input: {image_url:imageUrl, prompt:prompt.trim(), duration, resolution:"720p", enable_safety_checker:true}
    });
    const url = result?.data?.video?.url;
    if (!url) throw new Error("Сервис не вернул видео.");
    res.json({url,type:"video",duration});
  } catch(e) {
    console.error("video generation:",e);
    res.status(500).json({error:e?.message || "Не удалось создать видео."});
  }
});

app.use(express.static(path.join(__dirname,"public")));
app.get("*",(_req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.use((err,_req,res,_next)=>res.status(400).json({error:err.message || "Некорректный запрос."}));
app.listen(port,()=>console.log(`AI Studio: http://localhost:${port}`));
