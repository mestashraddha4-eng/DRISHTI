# DRISHTI AIOps

## Run on Windows

Open Command Prompt in this project folder:

```bat
py -m venv .venv
.venv\\Scripts\\activate
pip install -r requirements.txt
set SECRET_KEY=replace-with-a-long-random-secret
uvicorn backend:app --reload
```

Open http://127.0.0.1:8000, create an account, then log in..

## Add and monitor a server

1. Open **Servers** and add the display name and hostname.
2. Note the Server ID shown in the table.
3. Copy `drishti_token` from browser DevTools → Application → Local Storage.
4. Open a second Command Prompt in this project folder:

```bat
.venv\\Scripts\\activate
py collector.py --server-id 1 --token YOUR_TOKEN_HERE
```

Replace `1` with your Server ID. Keep the collector window running. For a remote machine, add `--url http://DASHBOARD_MACHINE_IP:8000`.

## Delete a server

Open **Servers** and click **Delete** in that server's Action column. Confirm the prompt. The API removes that server and its metrics, alerts, and insights.

## Notes

- The collector samples every 1 second by default. Use `--interval 2` for 2 seconds.
- `DRISHTI_TOKEN` can be set as an environment variable instead of passing `--token`.
- The collector intentionally has no built-in token; login tokens expire and must be freshly copied.
- This is a local/hackathon prototype. Use HTTPS, strong secret management, backups, rate limiting, and a security review before production deployment.
