const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const axios = require('axios');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const SOURCE_IMAGE_URL = process.env.SOURCE_IMAGE_URL;

// 配置持久化存储路径
const UPLOAD_DIR = '/data/images';

// 确保目录存在
if (!fs.existsSync(UPLOAD_DIR)) {
    console.log(`Creating upload directory: ${UPLOAD_DIR}`);
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// 配置 Multer 存储
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ storage: storage });

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// 透明代理与自动缓存路由
app.get('/images/:filename', async (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(UPLOAD_DIR, filename);

    // 1. 检查本地是否存在
    if (fs.existsSync(filePath)) {
        return res.sendFile(filePath);
    }

    // 2. 如果不存在且设置了 SOURCE_IMAGE_URL，尝试从源站抓取
    if (SOURCE_IMAGE_URL) {
        const sourceUrl = `${SOURCE_IMAGE_URL}/images/${filename}`;
        console.log(`Image not found locally, proxying from: ${sourceUrl}`);
        
        try {
            const response = await axios({
                method: 'get',
                url: sourceUrl,
                responseType: 'stream'
            });

            // 保存到本地以实现持久化
            const writer = fs.createWriteStream(filePath);
            response.data.pipe(writer);

            writer.on('finish', () => {
                console.log(`Successfully cached image: ${filename}`);
                res.sendFile(filePath);
            });

            writer.on('error', (err) => {
                console.error(`Error saving image: ${err}`);
                res.status(500).send('Error saving image');
            });
            
            return;
        } catch (error) {
            console.error(`Failed to fetch image from source: ${error.message}`);
        }
    }

    // 3. 如果都不行，返回 404
    res.status(404).send('Image not found');
});

// 提供测试用的公共目录
app.use(express.static('public'));

// 上传接口
app.post('/upload', upload.single('image'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded.' });
    }

    const imageUrl = `${req.protocol}://${req.get('host')}/images/${req.file.filename}`;
    res.json({
        message: 'Upload successful',
        url: imageUrl,
        filename: req.file.filename
    });
});

// Base64 上传接口
app.post('/upload-base64', (req, res) => {
    const { image, ext } = req.body;

    if (!image) {
        return res.status(400).json({ error: 'No image data provided.' });
    }

    try {
        // 移除 Base64 前缀 (如果存在)
        const base64Data = image.replace(/^data:image\/\w+;base64,/, "");
        const buffer = Buffer.from(base64Data, 'base64');
        
        const fileExt = ext || 'png';
        const filename = `${Date.now()}-${Math.round(Math.random() * 1E9)}.${fileExt}`;
        const filePath = path.join(UPLOAD_DIR, filename);

        fs.writeFileSync(filePath, buffer);

        const imageUrl = `${req.protocol}://${req.get('host')}/images/${filename}`;
        
        res.json({
            message: 'Upload successful',
            url: imageUrl,
            filename: filename
        });
    } catch (error) {
        console.error('Base64 upload error:', error);
        res.status(500).json({ error: 'Failed to save image.' });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    console.log(`Images are stored in: ${UPLOAD_DIR}`);
});
