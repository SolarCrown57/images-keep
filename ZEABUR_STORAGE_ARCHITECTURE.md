# Zeabur 图片持久化存储项目架构设计 (Zeabur Image Storage Architecture)

本文档描述了基于 Zeabur Volume 实现的图片上传与持久化存储系统的技术规格和架构方案。

## 1. 技术栈 (Tech Stack)

为了确保轻量、高效且易于部署，本项目采用以下技术栈：

- **运行时**: `Node.js`
- **Web 框架**: `Express.js` - 成熟、轻量且扩展性强。
- **文件处理**: `Multer` - 用于处理 `multipart/form-data` 格式的图片上传。
- **静态服务**: `Express Static` - 直接通过 HTTP 协议提供图片访问能力。
- **部署环境**: `Zeabur` - 利用其 Volume 功能实现跨部署的文件持久化。

## 2. 系统架构图 (System Architecture)

```mermaid
graph TD
    User([用户/前端应用]) -- "1. 访问 /images/:filename" --> Express[Express Server]
    Express -- "2. 检查本地" --> Volume["Zeabur Volume (/data/images)"]
    
    subgraph "透明代理与自动缓存 (Pull 模式)"
        Express -- "3. 本地缺失 -> 请求源站" --> Source["Source (antigravity2api)"]
        Source -- "4. 返回图片流" --> Express
        Express -- "5. 写入并持久化" --> Volume
    end
    
    Express -- "6. 返回给用户" --> User
```

## 3. 核心功能流程 (Core Workflows)

### 3.1 图片上传流程
1. 客户端发送包含图片文件的 `POST` 请求至 `/api/upload`。
2. 服务器通过中间件验证 `Authorization` 请求头（可选的 API Key 鉴权）。
3. `Multer` 接收文件流，生成唯一文件名（如 `timestamp-random.jpg`），并将其写入挂载的 Volume 路径 `/data/images`。
4. 服务器返回图片的完整访问 URL。

### 3.2 图片访问与自动缓存流程 (Pull 模式)
1. 用户访问 `https://<domain>.zeabur.app/images/<filename>`。
2. 服务器检查本地 `/data/images` 目录下是否存在该文件。
3. **命中**: 如果文件存在，直接返回文件流。
4. **未命中**: 如果文件不存在且配置了 `SOURCE_IMAGE_URL`：
    - 服务器向 `${SOURCE_IMAGE_URL}/images/<filename>` 发起请求。
    - 下载成功的图片流同时返回给用户并异步写入 `/data/images`。
5. **持久化**: 由于文件存储在 Zeabur Volume 中，即使项目重新构建或部署，已缓存的图片也不会丢失。

### 3.3 Base64 图片上传流程 (Push 模式)
1. 客户端发送 `POST` 请求至 `/upload-base64`，Body 包含 `image` (Base64 字符串)。
2. 服务器解析 Base64 数据，将其转换为二进制 Buffer。
3. 服务器生成唯一文件名并写入 Volume。
4. 返回图片的持久化 URL。

## 4. 透明代理配置指南 (Pull Mode Guide)

本项目通过“透明代理”功能，在不修改源站（如 `antigravity2api-nodejs`）代码的情况下实现图片持久化。

### 4.1 环境变量配置
在 Zeabur 的服务设置中配置以下环境变量：
- `SOURCE_IMAGE_URL`: 设置为 `antigravity2api-nodejs` 的公开访问地址（例如 `https://antigravity.zeabur.app`）。

### 4.2 运行逻辑
- 首次访问：图床本地无图 -> 从源站抓取 -> 保存到本地 -> 返回。
- 后续访问：图床本地有图 -> 直接返回（秒开，且源站无压力）。

## 5. 安全性建议 (Security Recommendations)

为了防止接口滥用，建议在后续版本中实现以下安全措施：

1. **API Key 校验**: 
   - 客户端请求时需带上 `Authorization: Bearer <YOUR_API_KEY>`。
   - 服务器校验该 Key 是否匹配环境变量中的 `UPLOAD_API_KEY`。
2. **速率限制 (Rate Limiting)**: 限制同一 IP 在单位时间内的上传次数。
3. **文件类型校验**: 严格校验上传内容的 MIME 类型，仅允许图片格式。

## 6. 目录结构设计 (Project Structure)

```text
zeabur-image-storage/
├── src/
│   ├── index.js          # 服务入口，配置 Express 和静态服务
│   ├── middleware/
│   │   └── auth.js       # API Key 鉴权逻辑
│   └── routes/
│       └── upload.js     # 处理上传逻辑的路由
├── zeabur.json           # Zeabur 部署配置文件
├── package.json          # 依赖管理
└── README.md
```

## 7. Zeabur 部署与 Volume 配置

### 7.1 Volume 挂载
在 Zeabur 中，需要在服务设置中添加一个 **Volume**：
- **挂载路径**: `/data`
- **说明**: 建议在 `/data` 下创建 `images` 子目录以组织数据。

### 7.2 环境变量 (Environment Variables)
- `UPLOAD_API_KEY`: 用于上传鉴权的密钥。
- `PORT`: 服务运行端口（默认为 3000）。
- `DOMAIN`: 服务部署后的域名，用于拼接返回的图片 URL（可选，也可通过请求头动态获取）。

### 7.3 zeabur.json 示例
```json
{
  "serviceName": "image-storage",
  "configs": {
    "volumes": [
      {
        "path": "/data",
        "name": "image-data"
      }
    ]
  }
}
```

## 8. 关键代码片段规格 (Implementation Specs)

### 8.1 透明代理逻辑实现
```javascript
app.get('/images/:filename', async (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(UPLOAD_DIR, filename);

    if (fs.existsSync(filePath)) {
        return res.sendFile(filePath);
    }

    if (SOURCE_IMAGE_URL) {
        const sourceUrl = `${SOURCE_IMAGE_URL}/images/${filename}`;
        try {
            const response = await axios({
                method: 'get',
                url: sourceUrl,
                responseType: 'stream'
            });
            const writer = fs.createWriteStream(filePath);
            response.data.pipe(writer);
            writer.on('finish', () => res.sendFile(filePath));
        } catch (error) {
            res.status(404).send('Image not found');
        }
    } else {
        res.status(404).send('Image not found');
    }
});
```

### 8.2 上传处理
```javascript
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});
```
