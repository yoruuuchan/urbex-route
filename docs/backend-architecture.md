# 后端架构

## 技术选型与目录

| 能力 | 选择与原因 |
| --- | --- |
| API | Python 3.12 起步，FastAPI / Pydantic 直接从请求和响应模型生成 OpenAPI。一个进程即可运行，也能给前端生成 TypeScript 类型。 |
| 数据 | Python 自带 SQLite。用 SQL 迁移、外键和事务约束单站数据，部署只需要一个持久化目录。 |
| 图片 | Pillow / pillow-heif 读取普通图片和手机 HEIC，统一保存为 WebP。图片内容按 SHA-256 命名，数据库负责归属、排序和元数据。 |
| 地图 | 高德 JS API 2.0 提供底图，后端 HTTPX 调高德 Web 服务。MIT 许可的 `coordTransform` 在本地完成 WGS84 / GCJ02 转换，范围判断与反算误差受该坐标模型限制。 |
| 运维与测试 | uv 锁定 Python 依赖。pytest 覆盖 HTTP、SQLite、图片及带失败分支的恢复。`openapi-typescript` 从同一份契约生成浏览器类型。 |

FastAPI 支持直接导出接口模型。图片与坐标选型有适配 Windows 的包，正式依赖版本以 `uv.lock` 为准。 [FastAPI 的 SDK 生成说明](https://fastapi.tiangolo.com/advanced/generate-clients/) · [Pillow HEIF](https://pypi.org/project/pillow-heif/) · [coordTransform](https://pypi.org/project/coordTransform/) · [openapi-typescript](https://openapi-ts.dev/cli)

```text
backend/urbex/       API、鉴权、数据库访问、图片、备份、高德适配、Mock
  migrations/      按版本执行的 SQLite SQL
backend/tests/      核心 API、完整备份、真实 HTTP 请求结构和契约测试
contracts/          OpenAPI、TypeScript 声明、虚构种子、接口请求与响应样例
docs/               后端架构与前端交接
frontend/           Antigravity 在自己的分支创建和维护
data/               本机运行数据，默认由服务创建并由 Git 忽略
```

后端以单进程运行。SQLite 使用 WAL。图片文件和数据库元数据通过进程内锁协调，写事务提交后才清理无引用的图片。自托管时将 `URBEX_DATA_DIR` 整个挂入持久化磁盘。同一个数据目录交给一个 API 实例管理。

FastAPI 从 `URBEX_FRONTEND_DIST` 托管前端构建产物，使页面、API 和高德安全代理共用站点地址。页面路径在直接打开或刷新时由 SPA 入口处理。 [整站启动说明](../README.md#构建并同源运行整站)

## 数据库设计

| 表 | 字段与关系 |
| --- | --- |
| `places` | UUID、名称、WGS84 坐标、地址及可空行政区字段、主类型、补充分类、个人状态、可进入状态和情报日期、普通与交通备注、创建及更新时间、软删除时间。 |
| `place_tags` | 地点 ID、标签、顺序。每个地点内同名标签只保留首次出现的位置。 |
| `place_links` | 地点 ID、顺序、URL、可空标题。编辑时随地点一次替换。 |
| `images` | 图片 UUID、地点 ID、内容哈希、顺序、宽高、大小及创建时间。相同内容可由多条图片记录引用，图片 URL 使用 UUID。 |
| `basket_items` | 地点 ID 唯一，按加入顺序取出。软删除后隐藏，撤销删除后回到原有位置。 |
| `saved_routes` | UUID、名称、规划起终点、有序地点 ID、方式、已完成地点 ID 和时间戳。手工起终点统一保存为 WGS84。 |
| `place_collections` | UUID、名称、有序地点 ID 数组及更新时间。软删除地点的引用保留，撤销删除后可再次在合集筛选中出现。 |
| `departure_points` | UUID、名称、WGS84 经纬度及更新时间。路线采用选用时的点位快照。 |

地点可设置一个主类型和多个补充分类。筛选候选汇总现有地点的类型、标签和城市行政区组合。列表按更新时间降序。同组筛选取并集，跨组取交集。距离筛选、附近和重复提醒统一用 WGS84 计算直线距离。软删除保留关联资料与恢复能力。

## 图片与备份

- 上传字段为 `file`，每次一张。JPEG、PNG、WebP、HEIC/HEIF、AVIF 输入上限 20 MiB 和 6400 万像素。服务器按 EXIF 方向旋转，最长边压到 2048 像素，存 WebP 并清除源元数据。每地最多 5 张，最早的剩余图片自动当封面。
- 图片通过带站点会话的 `/api/v1/images/{image_id}` 读取。`data/images/` 保存的是压缩图。新增图片的处理结果与已保存的地点相互独立。
- 备份以 `manifest.json` 记录 `formatVersion=3` 与 UTC `createdAt`。`data.json` 含 `places`、`images`、`basket`、`routes`、`collections`、`departurePoints`，图片目录中每个哈希保存一份 WebP。恢复兼容格式 1 和 2。密码、高德密钥和部署设置由部署者在 `.env` 管理。
- `validate` 读取文件目录、版本、JSON、引用关系、图片哈希与图像元数据，返回计数及 SHA-256。`restore` 要求同一份 ZIP 和 SHA-256，并再次验证后才在事务里整体替换。写入异常时回滚旧数据库，同时清理未被引用的新图片。ZIP 的原始及展开体积都受 `URBEX_BACKUP_MAX_MIB` 约束。
- GeoJSON 接口导出有效地点的 WGS84 Point FeatureCollection，同一坐标使用经度、纬度顺序。导入接受 Point Feature 或 Point FeatureCollection，整批写入使用同一事务，跳过名称和坐标匹配的现有地点。完整数据迁移使用 ZIP。 [GeoJSON RFC 7946](https://www.rfc-editor.org/rfc/rfc7946)

## 地图服务适配

- 高德 POI 由 `/v5/place/text` 返回关键词查询结果。`region` 提升区域内结果权重。逆地理编码使用 `/v3/geocode/regeo`，经度在前，保留六位小数。直辖市缺少 `city` 时使用 `province`。空地址的地点照常保存。 [高德 POI 2.0](https://lbs.amap.com/api/webservice/guide/api/newpoisearch) · [高德逆地理编码](https://lbs.amap.com/api/webservice/guide/api/georegeo)
- 高德 JS Key 与 Web 服务 Key 分别申领。浏览器取得 JS Key 后，通过同源 `/_AMapService` 使用安全代理。代理固定转发至高德的国内官方主机，服务器注入 `jscode`。Web 服务签名按控制台配置启用。 [高德 JS 安全密钥](https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode) · [Web 服务数字签名](https://lbs.amap.com/faq/quota-key/key/41181/)
- 地点在数据库里用 WGS84。高德落针、POI 与地图标记使用 GCJ02。每条地点和 POI 的 API 响应都返回 `coordinate` 和 `amapCoordinate`，让前端直接选用相应坐标。
- 站内卫星影像使用高德 JS API 2.0 的内置卫星图层，复用高德 Web 端 Key。`satelliteLayers` 用于描述后续接入的独立图源，目前为空。天地图影像可作为个人开发者的对照图源，站内接入时需要申请天地图 Key。 [高德卫星图层](https://lbs.amap.com/demo/jsapi-v2/example/layers/satellite) · [天地图地图服务](https://lbs.tianditu.gov.cn/server/MapService.html) · [天地图个人开发者指南](https://lbs.tianditu.gov.cn/server/guide.html)
- 高德限额归一成 `429 MAP_QUOTA_EXCEEDED`，连接和上游响应异常为 `502` 或 `504`，缺密钥为 `503`。界面应按操作查询，账号实际配额、授权范围及超额行为以高德控制台为准。 [高德错误码](https://lbs.amap.com/api/webservice/guide/tools/info/) · [基础服务计费](https://lbs.amap.com/pages/base_service_price) · [高德服务协议](https://lbs.amap.com/pages/terms/)

自动化测试覆盖高德请求路径、参数、签名、GCJ02 转换、响应字段、安全代理转发和错误映射。已在同源部署的站点实测高德矢量与卫星图层切换、重庆 POI 和逆地理编码。网页用设备报告的 WGS84 位置定位，并为高德显示转换一次。浏览器模拟已验收低精度更新到高精度、低精度超时和拒绝授权。 [浏览器定位精度](https://developer.mozilla.org/en-US/docs/Web/API/GeolocationCoordinates/accuracy)

## 路线规划

- 路线按手动排序的地点 ID 计算。公交和步行调用高德 2.0 API 逐段估算，公交起终点的 `citycode` 从逆地理编码获取，在一次算路请求内复用。驾车按相同顺序传入途经点，一条路线最多安排 16 个停靠点。 [高德路径规划 2.0](https://lbs.amap.com/api/webservice/guide/api/newroute)
- 每段独立返回时长、距离或失败原因。重试时只请求这一段。路线打开时重新读取地点坐标，再向高德估算交通时间。软删除的站点继续显示提示，并从新计算中跳过。
- 进度按路线和地点 ID 写入 SQLite。同一站点重复提交相同进度可安全重试。手机端从浏览器取得实时位置，或让使用者指定替代起点，再通过高德官方 URI 打开对应交通方式。 [高德导航交接](https://lbs.amap.com/api/uri-api/guide/travel/route)
- 顺序推荐在浏览器内从起点逐站选择直线距离最近的可用地点。确认后再更改草稿站序，原有的算路与单段重试逻辑沿用。
