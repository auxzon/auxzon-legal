# Running Auxzon Legal on a server

This puts the whole app on **one server**, for testing with **invented papers**. Before real client papers go in, everything under "Before real client data" in the [README](README.md) has to be done.

It is written for someone who has used a Linux server before. Allow about two hours, most of it waiting for accounts and DNS.

## What you need

| What | Notes |
|---|---|
| A server | Ubuntu 24.04, 64-bit Intel or AMD, 2 CPUs, **8 GB of memory**, 60 GB of disk, in India. The malware scanner alone uses 1 to 3 GB. |
| A name for the app | Such as `app.example.com`, with its DNS pointing at the server. |
| A bucket | Amazon S3 in Mumbai (`ap-south-1`). It holds the encrypted papers and copies of the encrypted backups. |
| A mail service | Any that gives an SMTP address with TLS. Sign-up links, reminders and alerts are sent through it. |
| Your own computer | To make the backup key, which must never be on the server. |

## 1. Make the bucket

1. Create a bucket in `ap-south-1`. Keep **Block all public access** on.
2. Create an access key, or better a role for the server, that may do only this:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "Resource": "arn:aws:s3:::YOUR-BUCKET/*" },
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::YOUR-BUCKET" }
  ]
}
```

With a role, set the server's metadata **hop limit to 2**, or the app inside its container cannot use the role.

## 2. Prepare the server

Open only these ports in the server's firewall: **80 and 443 for everyone, and 22 for your own address only**.

Install Docker from Docker's own packages, by following [its guide for Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Then get the app:

```bash
git clone https://github.com/auxzon/auxzon-legal.git && cd auxzon-legal/deploy
```

Security updates for Ubuntu should install themselves. Check that this prints `enabled`:

```bash
systemctl is-enabled unattended-upgrades
```

## 3. Make the backup key

On **your own computer**, install [age](https://github.com/FiloSottile/age) and run:

```bash
age-keygen -o backup.key
```

Keep `backup.key` in two safe places. **Without it no backup can be opened.** It also prints a public key, which starts with `age1`. Only that goes on the server.

## 4. Fill in the settings

```bash
./auxzon setup
```

This makes `server.env` with new secrets in it. Open it and fill in the empty lines:

```bash
nano server.env
```

Then copy `MASTER_KEY` to a safe place that is not the server, such as a password manager. **Without it no uploaded paper can ever be opened again.**

## 5. Start

```bash
./auxzon update
```

The first time takes 10 to 20 minutes. It ends with the address of the app, or says what is wrong. Open the address and sign up.

## 6. Watch it from outside

A server that is down cannot say so. Have an uptime service open `https://YOUR-NAME/api/health/ready` every minute and tell you when the answer is not 200.

## Everyday use

| Command | What it does |
|---|---|
| `./auxzon status` | What is running, the last backup, free disk |
| `./auxzon update` | Gets the newest version, backs up, updates and checks it |
| `./auxzon logs` | The latest messages |
| `./auxzon backup` | Makes a backup now |
| `./auxzon backups` | Lists the backups in the bucket |
| `./auxzon check` | Opens every paper, key and activity log to see that they are whole |
| `./auxzon stop` and `./auxzon start` | Stops and starts the app. Nothing is deleted. |

**Updating.** The app is away for a few seconds while the new version starts. If the new version does not become ready and the tables were not changed, the older one is started again by itself. If the tables were changed, it stops there and says so.

**Backups** are made every night at 2:00 in India and before every update. Each is encrypted, kept on the server and copied to the bucket. After `BACKUP_KEEP_DAYS` it is removed from both. You get an email if one fails or is late. The bucket is the only other copy, so **turn on versioning in the bucket**, and copy a backup to another account from time to time.

## Putting a backup back

Copy `backup.key` to the server's memory, not its disk, and remove it afterwards:

```bash
nano /dev/shm/backup.key
```

```bash
./auxzon backups
```

```bash
./auxzon restore auxzon-20260101-203000.dump.age /dev/shm/backup.key
```

```bash
rm /dev/shm/backup.key
```

It checks every paper at the end and tells you what to do next. The database from before is kept until you remove it. If the backup cannot be opened, everything goes back to how it was.

**On a new server**, when the old one is lost: do steps 2 and 4 with the **same** `MASTER_KEY`, bucket and backup public key as before, run `./auxzon update`, then restore.

Practise this once before you need it.

## How it is put together

- Only Caddy can be reached from the internet, on ports 80 and 443. It gets the certificate and writes down the visitor's real address.
- The web app can reach the API but not the database. The API has no public address.
- The app connects to the database with a checked certificate, made on the server the first time it starts.
- The web app, the API and the backup do not run as root and cannot change their own files.
- The backup has no master key. The web app has no secrets at all.
- `server.env` holds every secret in plain text, readable by its owner only. Whoever is an administrator of the server can read everything. **That is one of the reasons why this is not yet for real client papers.**

## Testing this setup

`deploy/test/run.sh` starts all of it on one computer, with stand-ins for the bucket and the mail service. It signs up, adds a paper, tries a test virus and a forged address, starts a broken version, and restores a backup with a wrong and then the right key. It needs Docker, Node 22, openssl and age. GitHub runs it for every pull request.

Not tested yet: a real server, a real certificate, Amazon S3 itself, a server role, a real mail service.
