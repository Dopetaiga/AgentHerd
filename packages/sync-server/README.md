# The sync server

It passes messages between your computers that run AgentHerd, and keeps them for one that is off. The
messages are encrypted; the server cannot read them
([ADR 0131](../../docs/adr/0131-the-owner-chooses-the-sync-server.md)). You run it on a machine of your
own that is always on and that all your computers can reach, for example a small cloud server.

[中文说明](README.zh-CN.md)

## What you need

- Node.js 22.13 or later on the server.
- One TCP port open to the internet, 8787 by default. On a cloud server you usually open it twice: in
  the provider's console (security group) and in the machine's own firewall.
- No domain name. The server makes its own certificate, and the address you copy into AgentHerd names
  it, so your computers talk to no other server.

## Set it up

1. Build the program on your computer, in this repository. It is one file.

   ```bash
   pnpm install
   pnpm --filter @agentherd/sync-server build
   scp packages/sync-server/dist/agentherd-sync.mjs you@203.0.113.7:
   ```

2. Start it on the server, with the server's public IP address:

   ```bash
   node agentherd-sync.mjs --data ~/agentherd-sync --public 203.0.113.7
   ```

   It asks you to set a password, at least 10 characters, and prints an address.

3. In AgentHerd, on your first computer: 牧场 → 添加设备 → 这是第一台. Enter the address and the
   password.
4. Add the other computers with the link AgentHerd shows. They need neither.

## Keep it running

With systemd, as `/etc/systemd/system/agentherd-sync.service`:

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
sudo node /opt/agentherd-sync/agentherd-sync.mjs password --data /var/lib/agentherd-sync
sudo systemctl enable --now agentherd-sync
sudo journalctl -u agentherd-sync -n 20          # the address
```

## Good to know

- **The data folder** holds the password's hash, the certificate and the waiting messages. Keep the
  certificate: with a new one your computers refuse the server. Losing the messages is harmless.
- **The password** decides who manages devices: you type it to add a device and to remove one. It does
  not open your messages, and nobody joins your devices with it alone. After five wrong tries the
  server waits, up to an hour; a restart of the server ends the wait.
- **Forgot the password, or want another?** Run the `password` command above again. The server uses it
  at once and your devices stay connected.
- **Lost all your computers?** With the address and the password a new computer starts over on the same
  server.
- **Limits:** 16 devices, 30 days, 200 MB of waiting messages, 256 KB each.
- **Your own certificate:** `--cert fullchain.pem --key privkey.pem --public sync.example.com`. Behind a
  proxy that adds HTTPS: `--http`.
- **Cloudflare:** the same program runs there (`src/cloudflare.ts`), but there is no way to install it
  for you yet.
