"""Run the local AirAhead API and Vite in one terminal."""
import json
import os
import signal
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
API = "http://127.0.0.1:8020"
SITE = "http://127.0.0.1:5173"
STATUS = "/api/live/status"


def ready(url, frontend=False):
    try:
        with urlopen(url + STATUS, timeout=3) as response:
            status = json.load(response)
        if not isinstance(status, dict) or status.get("source") != "open_meteo_cams_global":
            raise RuntimeError(f"Unexpected forecast service at {url}")
        if not status.get("direct_loaded") or not status.get("next_day_loaded"):
            raise RuntimeError("Forecast models are unavailable. See Fresh setup in README.md.")
        if frontend:
            with urlopen(url + "/@vite/client", timeout=3) as response:
                if "javascript" not in response.headers.get("Content-Type", ""):
                    raise RuntimeError(f"Expected Vite at {url}")
        return True
    except json.JSONDecodeError:
        raise RuntimeError(f"Unexpected response at {url}") from None
    except (URLError, TimeoutError):
        return False


def start_service(processes, url, command, frontend=False):
    if ready(url, frontend):
        print(f"Using existing service at {url}", flush=True)
        return
    process = subprocess.Popen(command, cwd=ROOT, creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)
    processes.append(process)
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Service exited during startup at {url}")
        if ready(url, frontend):
            return
        time.sleep(0.25)
    raise RuntimeError(f"Service startup timed out at {url}")


def main():
    signal.signal(signal.SIGBREAK, signal.default_int_handler)
    processes = []
    try:
        vite = ROOT / "frontend/node_modules/vite/bin/vite.js"
        if not vite.is_file():
            raise RuntimeError("Missing frontend dependencies. See Fresh setup in README.md.")
        start_service(processes, API, [
            sys.executable, "-B", "-m", "uvicorn", "backend.main:app",
            "--host", "127.0.0.1", "--port", "8020", "--reload",
            "--reload-dir", "backend", "--reload-dir", "src",
            "--limit-concurrency", "32", "--no-server-header", "--no-access-log",
        ])
        start_service(processes, SITE, [
            "node", str(vite), "frontend", "--host", "127.0.0.1", "--port", "5173", "--strictPort",
        ], frontend=True)
        print(f"AirAhead is ready at {SITE}.", flush=True)
        # AIRSCOPE_NO_BROWSER is the former name and still works.
        if not (os.getenv("AIRAHEAD_NO_BROWSER") or os.getenv("AIRSCOPE_NO_BROWSER")):
            webbrowser.open(SITE)
        if processes:
            print("Press Ctrl+C to stop the services started by this session.", flush=True)
        while processes:
            if any(process.poll() is not None for process in processes):
                raise RuntimeError("A service stopped. Check the output above.")
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    except (OSError, RuntimeError) as error:
        raise SystemExit(str(error)) from None
    finally:
        for process in reversed(processes):
            if process.poll() is None:
                try:
                    process.send_signal(signal.CTRL_BREAK_EVENT)
                except OSError:
                    process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.terminate()
                    process.wait()


if __name__ == "__main__":
    main()
