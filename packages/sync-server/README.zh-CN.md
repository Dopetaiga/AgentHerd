# 同步服务器

它在你几台装了 AgentHerd 的电脑之间转发消息，有电脑关机时先替它存着。消息是加密的，服务器看不到内容（[ADR 0131](../../docs/adr/0131-the-owner-chooses-the-sync-server.md)）。它装在你自己的机器上：这台机器要一直开着，几台电脑都能访问到，比如一台小的云服务器。

[English](README.md)

## 需要什么

- 服务器上有 Node.js 22.13 或更新的版本。
- 一个对外开放的 TCP 端口，默认 8787。云服务器通常要开两处：服务商控制台里的安全组，和机器自己的防火墙。
- 不需要域名。服务器会自己生成证书，你复制到 AgentHerd 的地址里带着它的指纹，所以你的电脑只会连这一台。

## 安装

1. 在你的电脑上，进入这个仓库，把程序打包成一个文件，再传到服务器：

   ```bash
   pnpm install
   pnpm --filter @agentherd/sync-server build
   scp packages/sync-server/dist/agentherd-sync.mjs you@203.0.113.7:
   ```

2. 在服务器上启动，`--public` 后面写服务器的公网 IP：

   ```bash
   node agentherd-sync.mjs --data ~/agentherd-sync --public 203.0.113.7
   ```

   它会打印一个地址和一个访问码。

3. 在第一台电脑的 AgentHerd 里点「牧场」→「添加设备」→「这是第一台」，把两样填进去。
4. 其他电脑用 AgentHerd 给的链接加入，不需要访问码。

## 让它一直运行

用 systemd 的话，新建 `/etc/systemd/system/agentherd-sync.service`：

```ini
[Unit]
Description=AgentHerd sync server
After=network-online.target

[Service]
User=agentherd-sync
ExecStart=/usr/bin/node /opt/agentherd-sync/agentherd-sync.mjs --data /var/lib/agentherd-sync --public 203.0.113.7
Restart=always
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/agentherd-sync

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --shell /usr/sbin/nologin agentherd-sync
sudo mkdir -p /opt/agentherd-sync
sudo cp agentherd-sync.mjs /opt/agentherd-sync/
sudo install -d -m 700 -o agentherd-sync /var/lib/agentherd-sync
sudo systemctl enable --now agentherd-sync
sudo journalctl -u agentherd-sync -n 20          # 看地址
sudo cat /var/lib/agentherd-sync/access-code     # 看访问码
```

## 其他说明

- **数据文件夹**里是访问码、证书和还没送到的消息。证书要留着：换了证书，你的电脑会拒绝连接。消息丢了没关系。
- **访问码**只决定谁能用你的服务器，拿到它也看不到你的消息。
- **上限**：16 台设备，消息最多存 30 天、共 200 MB，每条 256 KB。
- **用自己的证书**：`--cert fullchain.pem --key privkey.pem --public sync.example.com`。前面有反向代理负责 HTTPS 时用 `--http`。
- **Cloudflare**：同一个程序也能在上面跑（`src/cloudflare.ts`），但现在还没有一键安装。
