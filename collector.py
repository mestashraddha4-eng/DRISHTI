"""DRISHTI one-second local system collector.

Only allow-listed numeric system metrics are sent to the dashboard API.
No process names, file contents, credentials, or customer payloads are collected.
"""
import os
import time
import argparse
import socket

import psutil
import requests


def main():
    parser = argparse.ArgumentParser(description="DRISHTI live system collector")
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--server-id", type=int, required=True)
    parser.add_argument("--token", default=os.getenv("DRISHTI_TOKEN", ""),
                        help="Bearer token copied after logging in (or set DRISHTI_TOKEN)")
    parser.add_argument("--interval", type=float, default=1.0,
                        help="Sampling interval in seconds (default: 1)")
    args = parser.parse_args()

    if not args.token:
        raise SystemExit("Pass --token or set the DRISHTI_TOKEN environment variable.")
    if args.interval < 0.5:
        raise SystemExit("Use an interval of at least 0.5 seconds.")

    endpoint = f"{args.url.rstrip('/')}/api/servers/{args.server_id}/metrics"
    headers = {"Authorization": f"Bearer {args.token}"}

    # Prime psutil counters. The first CPU percentage sample is not meaningful.
    psutil.cpu_percent(interval=None)
    previous_net = psutil.net_io_counters()
    previous_disk = psutil.disk_io_counters()
    previous_time = time.monotonic()
    next_tick = time.monotonic() + args.interval

    print(f"DRISHTI LIVE | {socket.gethostname()} | every {args.interval:g}s")
    print("Sending CPU, RAM, disk capacity, network throughput and disk I/O rates.")

    with requests.Session() as session:
        while True:
            wait = next_tick - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            now = time.monotonic()
            elapsed = max(now - previous_time, 0.001)

            cpu = psutil.cpu_percent(interval=None)
            memory = psutil.virtual_memory().percent
            disk = psutil.disk_usage(os.path.abspath(os.sep)).percent

            net = psutil.net_io_counters()
            disk_io = psutil.disk_io_counters()
            network_in = max(0, net.bytes_recv - previous_net.bytes_recv) / 1024 / elapsed
            network_out = max(0, net.bytes_sent - previous_net.bytes_sent) / 1024 / elapsed
            disk_read = max(0, disk_io.read_bytes - previous_disk.read_bytes) / 1024 / elapsed
            disk_write = max(0, disk_io.write_bytes - previous_disk.write_bytes) / 1024 / elapsed

            payload = {
                "cpu": round(cpu, 2),
                "memory": round(memory, 2),
                "disk": round(disk, 2),
                "network_in": round(network_in, 2),
                "network_out": round(network_out, 2),
                "disk_read": round(disk_read, 2),
                "disk_write": round(disk_write, 2),
            }

            previous_net, previous_disk, previous_time = net, disk_io, now

            try:
                response = session.post(endpoint, json=payload, headers=headers, timeout=3)
                response.raise_for_status()
                print(
                    f"CPU {cpu:5.1f}% | RAM {memory:5.1f}% | DISK {disk:5.1f}% | "
                    f"NET ↓ {network_in:8.2f} ↑ {network_out:8.2f} KB/s | "
                    f"DISK I/O R {disk_read:8.2f} W {disk_write:8.2f} KB/s",
                    flush=True,
                )
            except requests.RequestException as exc:
                print(f"API connection issue: {exc}", flush=True)

            next_tick += args.interval
            if next_tick <= time.monotonic():
                # Do not run a burst of catch-up samples after a slow API response.
                next_tick = time.monotonic() + args.interval


if __name__ == "__main__":
    main()
