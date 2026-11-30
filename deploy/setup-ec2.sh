#!/usr/bin/env bash
# Adds HobbyHub to the SAME Amazon Linux 2023 server that already runs CarePlus.
# Run from the project folder:   bash deploy/setup-ec2.sh
# It reuses nginx, Node.js and MariaDB, creates its own database, and serves the site at  http://YOUR-IP/hobbies/
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/hobbyhub
ENV_FILE=/etc/hobbyhub.env
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@hobbyhub.example}"

echo "==> Checking the server"
for tool in nginx mysql node; do
  command -v "$tool" >/dev/null 2>&1 || { echo "ERROR: $tool is not installed. Run this on the server where CarePlus is already installed."; exit 1; }
done
sudo systemctl is-active --quiet mariadb || sudo systemctl start mariadb

echo "==> Creating the database"
DB_PASSWORD="$(openssl rand -hex 16)"
sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS hobbyhub CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'hobbyhub'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
CREATE USER IF NOT EXISTS 'hobbyhub'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER 'hobbyhub'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER 'hobbyhub'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON hobbyhub.* TO 'hobbyhub'@'localhost';
GRANT ALL PRIVILEGES ON hobbyhub.* TO 'hobbyhub'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

echo "==> Installing the website"
id hobbyhub >/dev/null 2>&1 || sudo useradd --system --home "$APP" --shell /sbin/nologin hobbyhub
sudo mkdir -p "$APP"
sudo cp -r "$SRC"/server.js "$SRC"/package.json "$SRC"/lib "$SRC"/db "$SRC"/public "$APP"/
( cd "$APP" && sudo npm install --omit=dev --no-audit --no-fund )
sudo chown -R hobbyhub:hobbyhub "$APP"

sudo tee "$ENV_FILE" >/dev/null <<ENV
PORT=3002
TZ=Africa/Nairobi
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=hobbyhub
DB_PASSWORD=${DB_PASSWORD}
DB_NAME=hobbyhub
ENV
sudo chmod 600 "$ENV_FILE"

echo "==> Creating tables and the admin account"
sudo bash -c "set -a; . $ENV_FILE; set +a; cd $APP && ADMIN_EMAIL='$ADMIN_EMAIL' node db/seed.js"

echo "==> Starting the website"
sudo cp "$SRC/deploy/hobbyhub.service" /etc/systemd/system/hobbyhub.service
sudo systemctl daemon-reload
sudo systemctl enable --now hobbyhub
sudo systemctl restart hobbyhub

echo "==> Adding HobbyHub to nginx (CarePlus stays untouched)"
sudo mkdir -p /etc/nginx/apps.d
sudo cp "$SRC/deploy/nginx-hobbyhub.conf" /etc/nginx/apps.d/hobbyhub.conf
if ! sudo grep -q 'apps.d/\*.conf' /etc/nginx/nginx.conf; then
  sudo cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.before-hobbyhub
  sudo sed -i '0,/^[[:space:]]*location \/ {/s//    include \/etc\/nginx\/apps.d\/*.conf;\n&/' /etc/nginx/nginx.conf
fi
if ! sudo nginx -t; then
  echo "ERROR: nginx rejected the change. Restoring the old settings."
  [ -f /etc/nginx/nginx.conf.before-hobbyhub ] && sudo cp /etc/nginx/nginx.conf.before-hobbyhub /etc/nginx/nginx.conf
  sudo rm -f /etc/nginx/apps.d/hobbyhub.conf
  exit 1
fi
sudo systemctl reload nginx

TOKEN="$(curl -s -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' || true)"
IP="$(curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4 || true)"
echo
echo "Done. Open:  http://${IP:-YOUR-PUBLIC-IP}/hobbies/"
echo "(Use http, not https. Do not forget the /hobbies/ at the end.)"
