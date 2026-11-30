# HobbyHub: organize your hobbies

A website to keep track of your hobbies and the time you spend on them.

* **Users** sign up, add hobbies (category, status, optional weekly goal), log time after each session (date, minutes, notes), and see a dashboard: this week, last 30 days, current streak, a 7-day chart, weekly goal progress and the hobbies they spend most time on. Hobbies are private to each user.
* **Admin** manages the category list, blocks/unblocks users and sees site totals. Admins cannot see users' hobby details.
* **Stack:** Node.js (no framework) + MySQL/MariaDB + plain HTML/JavaScript. Passwords are hashed (scrypt), sessions live in the database, and there is login rate limiting and security headers.
* All links and requests are relative, so the site works at `/` and also under `/hobbies/`.

## Add it to the server that already runs CarePlus
HobbyHub shares the same Linux server (nginx, Node.js, MariaDB) and appears at **http://YOUR-IP/hobbies/**. CarePlus stays at the main address. HobbyHub gets its own database and service, so the two sites do not affect each other.

On the server (EC2 Instance Connect, "In web browser" tab), run one at a time:
```bash
git clone https://github.com/YOUR-USERNAME/hobbyhub.git
cd hobbyhub
bash deploy/setup-ec2.sh
```
At the end it prints the address and the **admin email and password** (shown once).

## Update later
`cd hobbyhub && git pull && bash deploy/setup-ec2.sh` (admin account and data are kept).

## Useful commands on the server
* Status: `sudo systemctl status hobbyhub`
* Log: `sudo journalctl -u hobbyhub -f`
* Restart: `sudo systemctl restart hobbyhub`
* Database: `sudo mysql hobbyhub`
* Backup: `sudo mysqldump hobbyhub > hobbyhub-backup.sql`

## Run it on your own computer
Needs Node 18+ and MySQL/MariaDB. Create a database and user, then:
```bash
npm install
export DB_HOST=127.0.0.1 DB_USER=hobbyhub DB_PASSWORD=... DB_NAME=hobbyhub
npm run seed && npm start      # http://127.0.0.1:3002
```
`npm test` runs 70 backend checks using a temporary in-memory database (no MySQL needed).
