# 闲猫助手推广子域

推广入口用独立子域，打开即助手产品页（`/helper`），避免和主站市场首页抢注意力。

## 线上约定

| 项 | 值 |
|---|---|
| 默认子域 | `helper.idlicat.com` |
| 落地 | `https://helper.idlicat.com/` → **302** → `/helper` |
| 主站仍可用 | `https://idlicat.com/helper` |
| 覆盖主机名 | 环境变量 `TM_HELPER_HOSTS`（逗号分隔）；前端可选 `VITE_HELPER_HOSTS` |

应用侧已识别上述 Host（含 `X-Forwarded-Host`）。反代只要把子域指到**同一套**宿主 `8080`（与 `idlicat.com` 相同 upstream）即可，不必单独起服务。

## 你需要做的部署动作

1. **DNS**  
   给 `helper.idlicat.com` 做 `CNAME`（或同 IP 的 `A`）指向与 `idlicat.com` 相同的解析目标（Cloudflare / 隧道 / 机器 IP）。

2. **TLS**  
   证书 SAN 或 Cloudflare Universal SSL 需包含 `helper.idlicat.com`。若用 Cloudflare 代理，打开橙色云即可。

3. **反代 `server_name`**  
   若 nginx 写死了 `server_name idlicat.com;`，改成同时接受子域，例如：

   ```nginx
   server_name idlicat.com www.idlicat.com helper.idlicat.com;
   ```

   `location /` 继续 `proxy_pass` 到 `127.0.0.1:8080`，并保留：

   ```nginx
   proxy_set_header Host $host;
   proxy_set_header X-Forwarded-Host $host;
   proxy_set_header X-Forwarded-Proto $scheme;
   ```

4. **环境变量（可选）**  
   默认已认 `helper.idlicat.com`。若要用别的名字：

   ```bash
   TM_HELPER_HOSTS=helper.idlicat.com,xm.idlicat.com
   ```

5. **发版**  
   需包含本改动的宿主 / `market-web` 镜像；仅改 DNS 而旧二进制不会把 `/` 指到助手页。

## 验收

```bash
curl -sI https://helper.idlicat.com/ | head -n 5
# 期望：HTTP/2 302，Location: /helper

curl -sI https://helper.idlicat.com/helper | head -n 5
# 期望：200，Content-Type 为 HTML
```

浏览器打开 `https://helper.idlicat.com/` 应看到「闲猫助手」产品页（无市场顶栏）。

## 推广链接

管理端「推广渠道」落地路径可填 `/`，专属链接主机改成子域，例如：

`https://helper.idlicat.com/?ch=你的渠道码`

（渠道码仍由主站同一套 `promo` 接口统计；子域与主站同源后端。）
