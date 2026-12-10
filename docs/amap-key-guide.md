# 高德地图 Key 申请与配置指引

如果你从 GitHub 自部署 CocoDot 或自行编译 Android APK，可以配置高德开放平台 Key 来启用地图、地点搜索和路线规划。

> **说明**：即使暂不配置高德 Key，地点收藏、图片上传、合集、离线示意底图、GeoJSON 与完整 ZIP 备份仍然全部可用。

---

## 一、申请两把免费个人 Key（约 3 分钟）

1. 打开高德开放平台控制台：[https://lbs.amap.com/](https://lbs.amap.com/)，注册并完成个人开发者实名认证（免费，个人额度足够日常私人使用）。
2. 进入「**应用管理 → 我的应用**」，点击「**创建新应用**」（名称任意，例如 `CocoDot`）。
3. 在该应用下**分别添加两个 Key**：

| 序号 | 平台类型 | 获取到的字段 | 用途 |
| :--- | :--- | :--- | :--- |
| **Key 1** | **Web 端（JS API）** | `Key` + `安全密钥 (jscode)` | 高德底图、路况、卫星影像，以及本地模式的公交 / 地铁规划 |
| **Key 2** | **Web 服务** | `Key` | 自部署后端及 Android 本地模式的地点搜索、逆地理编码和算路 |

> **安全提示**：不要把高德安全密钥写死在公开仓库里。本项目通过后端的 `/_AMapService` 同源反代注入安全密钥，浏览器端不会明文暴露 `jscode`。

---

## 二、填入 `.env` 环境变量

复制仓库根目录的 `.env.example` 为 `.env`，填入上面申请到的 3 个值：

```dotenv
# Web 端（JS API）Key 与对应的安全密钥
URBEX_AMAP_JS_KEY=你的_Web端_JS_API_Key
URBEX_AMAP_JS_SECURITY_CODE=你的_Web端_安全密钥_jscode

# Web 服务 Key（用于 POI 搜索、逆地理编码与算路）
URBEX_AMAP_WEB_SERVICE_KEY=你的_Web服务_Key
```

保存后重启后端服务（或重启 Docker 容器），刷新页面即可在「**设置 → 地图服务状态**」看到两项均显示绿色「已配置 / 可用」。

---

## 三、Android APK 用户说明

- 如果你连接的是**自己部署好的 HTTPS 服务端**：只需要在服务端 `.env` 配置一次上述高德 Key，手机端安装 APK 后直接登录即可享受完整高德地图，无需在手机端重复填写 Key。
- 如果你想自行修改 APK 指向自己的域名：修改前端/Capacitor 配置中的服务器地址后重新打包即可（详见项目根目录 `README.md`）。

---

## 常见问题

1. **底图加载空白或提示 `INVALID_USER_SCODE`**。检查 `URBEX_AMAP_JS_SECURITY_CODE` 是否与 Web 端 JS Key 匹配，并确认反向代理会将 `/_AMapService/*` 转发到 FastAPI 后端。
2. **本地模式下能看到地图，但地点搜索或逆地理编码不可用**。可在设置的高级选项中填写「Web 服务」Key。公交和地铁规划可使用已配置的 Web 端 JS Key 与安全密钥。
3. **定位按钮提示精度不足或权限不可用**：浏览器定位（Geolocation API）要求站点运行在 **HTTPS** 或 `localhost` 下，并在系统/浏览器设置里允许定位权限。
