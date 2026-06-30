# devicespec-scraper

从 [DeviceSpecifications](https://www.devicespecifications.com) 抓取手机规格数据，输出结构化 JSON，便于做机型对比、数据分析或训练数据集。

## 特性

- 按品牌遍历全站手机机型，解析规格页为统一 schema
- 自动过滤平板、手表、耳机等非手机设备
- 支持按年份、品牌筛选，可限制抓取数量
- 断点续爬：每台设备写入进度，断网或 Ctrl+C 后重跑即可继续
- 自动处理人机验证页，会话保存后可无头模式运行
- 浏览器断连时自动重连

## 环境要求

- Node.js 18+
- 本机已安装 [Google Chrome](https://www.google.com/chrome/)（Playwright 通过 `channel: 'chrome'` 启动）

## 安装

```bash
git clone https://github.com/<your-username>/devicespec-scraper.git
cd devicespec-scraper
npm install
npx playwright install chrome
```

## 快速开始

### 1. 首次登录（保存会话）

目标站有人机验证，**第一次需要可见浏览器**完成验证并保存 cookie：

```bash
npm run explore
```

浏览器打开后会访问首页和一个品牌页。若出现验证勾选框，脚本会尝试自动点击；若失败，请手动完成验证。结束后会话写入 `data/session.json`。

### 2. 小规模试跑

```bash
npm run scrape:test
```

默认只抓 Samsung 前 5 台，结果写入 `data/phones.json`。

### 3. 正式抓取

```bash
# 有界面模式（推荐首次或 session 过期时）
npm run scrape

# 无头模式（需已有 data/session.json）
npm run scrape:2022
```

`scrape:2022` 等价于：

```bash
node scrape.js --headless --min-year 2022
```

中断后用同一命令继续：

```bash
npm run scrape:continue
```

## 命令行参数

```text
node scrape.js [options]

Options:
  --headless           无头模式（需要已保存的 data/session.json）
  --min-year <year>    最小发布年份（默认：当前年 - 3）
  --max-year <year>    最大发布年份（默认：当前年）
  --strict-year        跳过无法解析年份且不在范围内的机型
  --brand-limit <n>    限制品牌数量
  --device-limit <n>   限制保存的机型数量
  --brands <names>     品牌过滤，逗号分隔，如 Samsung,Apple
  --delay <ms>         每个机型页面间隔（默认 800）
  --output <file>      输出 JSON 路径（默认 data/phones.json）
  --help               显示帮助
```

### 示例

```bash
# 只抓三星、苹果，各品牌最多 20 台
node scrape.js --brands Samsung,Apple --device-limit 20

# 2023–2026 年机型
node scrape.js --min-year 2023 --max-year 2026

# 无头 + 严格年份过滤
node scrape.js --headless --min-year 2022 --strict-year
```

## 输出文件

| 文件 | 说明 |
|------|------|
| `data/phones.json` | 最终机型数据数组 |
| `data/progress.json` | 爬取进度（已完成 URL、统计、断点位置） |
| `data/session.json` | 浏览器会话（cookie 等，**勿提交到 Git**） |

清空进度重新抓取：删除 `data/progress.json`（可选同时删除 `data/phones.json`）。

## 数据 schema

每条记录示例：

```json
{
  "name": "Galaxy S24",
  "brand": "Samsung",
  "url": "https://www.devicespecifications.com/en/model/xxxxxxxx",
  "model_id": "xxxxxxxx",
  "release_year": 2024,
  "Dimensions": {
    "width": { "value": 70.6, "unit": "mm" },
    "height": { "value": 147.0, "unit": "mm" },
    "thickness": { "value": 7.6, "unit": "mm" }
  },
  "Weight": { "value": 167, "unit": "g" },
  "SoC": "Qualcomm Snapdragon 8 Gen 3",
  "CPU": "...",
  "GPU": "...",
  "RAM": "8 GB (gigabytes)",
  "Storage": "256 GB (gigabytes)",
  "Display": "Dynamic AMOLED | 6.2 in | ...",
  "Battery": "4000 mAh (milliampere-hours) | Li-Ion",
  "OS": "Android 14",
  "Camera": "Main rear camera: ...; Front camera: ...",
  "SIM_card": "...",
  "Wi-Fi": "...",
  "USB": "...",
  "Bluetooth": "...",
  "Positioning": "GPS, GLONASS, ..."
}
```

`release_year` 优先从机型名称中的 `(2024)` 等形式解析；无法解析时为 `null`。

## 项目结构

```text
devicespec-scraper/
├── scrape.js          # CLI 入口
├── explore.js         # 首次探索 & 保存会话
├── src/
│   ├── browser.js     # Playwright、验证页、断连重连
│   ├── scraper.js     # 品牌/机型遍历与进度
│   └── parser.js      # HTML → JSON schema
└── data/              # 运行时生成（已在 .gitignore）
```

## 注意事项

- 请合理设置 `--delay`，避免对目标站造成过大压力。
- 本工具仅供学习与研究；使用前请自行确认 [DeviceSpecifications](https://www.devicespecifications.com) 的服务条款与 robots 规则。
- 站点结构或验证机制变更可能导致解析失败，欢迎提 Issue / PR。
- `data/session.json` 含登录态，请勿公开分享。

## 开发

```bash
# 查看页面结构与规格字段（调试用）
npm run explore
```

## License

[ISC](LICENSE)
