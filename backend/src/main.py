from __future__ import annotations

import posixpath
import time
from datetime import datetime
from typing import Any

import requests
from e2b import Sandbox
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

HOME_PATH = "/home/user"
OPENCODE_PORT = 4096
SANDBOX_TIMEOUT_SECONDS = 3600
INSTALL_TIMEOUT_SECONDS = 1800
LAUNCH_WAIT_SECONDS = 180
POLL_INTERVAL_SECONDS = 2
SESSION_METADATA = {"app": "opencode-e2b-runner"}

CREATE_XDG_OPEN_STUB_COMMAND = r"""
set -e
mkdir -p /home/user/.local/bin
cat <<'EOF' > /home/user/.local/bin/xdg-open
#!/usr/bin/env sh
exit 0
EOF
chmod +x /home/user/.local/bin/xdg-open
""".strip()

PREPARE_RUNTIME_COMMAND = f"""
set -e
{CREATE_XDG_OPEN_STUB_COMMAND}
node -v
npm -v
npm i -g opencode-ai
""".strip()

LAUNCH_OPENCODE_COMMAND = f"""
set -e
export PATH="/home/user/.local/bin:$PATH"
cd {HOME_PATH}
opencode web --hostname 0.0.0.0 --port {OPENCODE_PORT}
""".strip()

app = FastAPI(title="OpenCode E2B Runner API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class LaunchRequest(BaseModel):
    apiKey: str = Field(min_length=1)
    template: str | None = None


class SandboxActionRequest(BaseModel):
    apiKey: str = Field(min_length=1)
    sandboxId: str = Field(min_length=1)


class ResumeRequest(SandboxActionRequest):
    template: str | None = None
    opencodeUrl: str | None = None
    opencodePid: int | None = None


class DirectoryResponse(BaseModel):
    path: str
    files: list[dict[str, Any]]


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "healthy"}


@app.post("/api/sandboxes/launch")
def launch_sandbox(payload: LaunchRequest) -> dict[str, Any]:
    template = (payload.template or "opencode").strip() or "opencode"

    try:
        sandbox = Sandbox.create(
            template=template,
            timeout=SANDBOX_TIMEOUT_SECONDS,
            metadata=SESSION_METADATA,
            allow_internet_access=True,
            network={"allow_public_traffic": True},
            lifecycle={"on_timeout": "pause", "auto_resume": True},
            api_key=payload.apiKey,
        )

        sandbox.commands.run(
            f"bash -lc {shell_quote(PREPARE_RUNTIME_COMMAND)}",
            cwd=HOME_PATH,
            timeout=INSTALL_TIMEOUT_SECONDS,
        )

        opencode_handle = sandbox.commands.run(
            f"bash -lc {shell_quote(LAUNCH_OPENCODE_COMMAND)}",
            background=True,
            cwd=HOME_PATH,
            timeout=0,
        )

        opencode_url = f"https://{sandbox.get_host(OPENCODE_PORT)}"
        url_ready = wait_for_url(opencode_url)
        sandbox_info = Sandbox.get_info(sandbox.sandbox_id, api_key=payload.apiKey)
        files = list_directory(sandbox, HOME_PATH)

        return build_response(
            sandbox_id=sandbox.sandbox_id,
            template=template,
            sandbox_state=getattr(sandbox_info, "state", "running"),
            opencode_url=opencode_url,
            opencode_pid=opencode_handle.pid,
            url_ready=url_ready,
            files=files,
            message=(
                "Sandbox created, OpenCode installed, and the web interface was started."
                if url_ready
                else "Sandbox created and OpenCode was started, but the web URL did not become ready in time."
            ),
        )
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - depends on remote E2B runtime
        raise external_error("Failed to launch the sandbox", exc) from exc


@app.post("/api/sandboxes/pause")
def pause_sandbox(payload: SandboxActionRequest) -> dict[str, Any]:
    try:
        Sandbox.pause(payload.sandboxId, api_key=payload.apiKey)
        sandbox_info = Sandbox.get_info(payload.sandboxId, api_key=payload.apiKey)
        return {
            "sandboxId": payload.sandboxId,
            "sandboxState": getattr(sandbox_info, "state", "paused"),
            "message": "Sandbox paused.",
        }
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - depends on remote E2B runtime
        raise external_error("Failed to pause the sandbox", exc) from exc


@app.post("/api/sandboxes/resume")
def resume_sandbox(payload: ResumeRequest) -> dict[str, Any]:
    try:
        sandbox = Sandbox.connect(
            payload.sandboxId,
            timeout=SANDBOX_TIMEOUT_SECONDS,
            api_key=payload.apiKey,
        )
        sandbox.set_timeout(SANDBOX_TIMEOUT_SECONDS)

        opencode_url = payload.opencodeUrl or f"https://{sandbox.get_host(OPENCODE_PORT)}"
        url_ready = wait_for_url(opencode_url, timeout_seconds=20)
        opencode_pid = payload.opencodePid

        if not url_ready:
            sandbox.commands.run(
                f"bash -lc {shell_quote(CREATE_XDG_OPEN_STUB_COMMAND)}",
                cwd=HOME_PATH,
                timeout=120,
            )
            relaunched = sandbox.commands.run(
                f"bash -lc {shell_quote(LAUNCH_OPENCODE_COMMAND)}",
                background=True,
                cwd=HOME_PATH,
                timeout=0,
            )
            opencode_pid = relaunched.pid
            url_ready = wait_for_url(opencode_url, timeout_seconds=60)

        sandbox_info = Sandbox.get_info(payload.sandboxId, api_key=payload.apiKey)
        files = list_directory(sandbox, HOME_PATH)

        return build_response(
            sandbox_id=payload.sandboxId,
            template=(payload.template or getattr(sandbox_info, "template_id", "opencode") or "opencode"),
            sandbox_state=getattr(sandbox_info, "state", "running"),
            opencode_url=opencode_url,
            opencode_pid=opencode_pid,
            url_ready=url_ready,
            files=files,
            message=(
                "Sandbox resumed successfully."
                if url_ready
                else "Sandbox resumed, but the OpenCode web URL is still warming up."
            ),
        )
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - depends on remote E2B runtime
        raise external_error("Failed to resume the sandbox", exc) from exc


@app.get("/api/sandboxes/{sandbox_id}")
def get_sandbox_status(
    sandbox_id: str,
    apiKey: str = Query(..., min_length=1),
    template: str | None = Query(None),
    opencodeUrl: str | None = Query(None),
) -> dict[str, Any]:
    try:
        sandbox_info = Sandbox.get_info(sandbox_id, api_key=apiKey)
        url_ready = wait_for_url(opencodeUrl, timeout_seconds=5) if opencodeUrl else False
        return {
            "sandboxId": sandbox_id,
            "template": template or getattr(sandbox_info, "template_id", "opencode") or "opencode",
            "sandboxState": getattr(sandbox_info, "state", "unknown"),
            "timeoutSeconds": SANDBOX_TIMEOUT_SECONDS,
            "homePath": HOME_PATH,
            "opencodePort": OPENCODE_PORT,
            "opencodeUrl": opencodeUrl,
            "urlReady": url_ready,
        }
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - depends on remote E2B runtime
        raise external_error("Failed to fetch sandbox status", exc) from exc


@app.get("/api/sandboxes/{sandbox_id}/files", response_model=DirectoryResponse)
def get_sandbox_files(
    sandbox_id: str,
    apiKey: str = Query(..., min_length=1),
    path: str = Query(HOME_PATH),
) -> DirectoryResponse:
    safe_path = normalize_home_path(path)

    try:
        sandbox = Sandbox.connect(
            sandbox_id,
            timeout=SANDBOX_TIMEOUT_SECONDS,
            api_key=apiKey,
        )
        sandbox.set_timeout(SANDBOX_TIMEOUT_SECONDS)
        return DirectoryResponse(path=safe_path, files=list_directory(sandbox, safe_path))
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover - depends on remote E2B runtime
        raise external_error("Failed to list sandbox files", exc) from exc


def build_response(
    *,
    sandbox_id: str,
    template: str,
    sandbox_state: str,
    opencode_url: str,
    opencode_pid: int | None,
    url_ready: bool,
    files: list[dict[str, Any]],
    message: str,
) -> dict[str, Any]:
    return {
        "sandboxId": sandbox_id,
        "template": template,
        "sandboxState": sandbox_state,
        "timeoutSeconds": SANDBOX_TIMEOUT_SECONDS,
        "homePath": HOME_PATH,
        "opencodePort": OPENCODE_PORT,
        "opencodeUrl": opencode_url,
        "opencodePid": opencode_pid,
        "urlReady": url_ready,
        "files": files,
        "message": message,
    }


def list_directory(sandbox: Sandbox, path: str) -> list[dict[str, Any]]:
    entries = sandbox.files.list(path)
    serialized = [serialize_entry(entry) for entry in entries]
    return sorted(serialized, key=lambda item: (item["type"] != "dir", item["name"].lower()))


def serialize_entry(entry: Any) -> dict[str, Any]:
    entry_type = getattr(getattr(entry, "type", None), "value", None)
    if entry_type is None:
        entry_type = getattr(getattr(entry, "type", None), "name", "unknown").lower()

    modified_time = getattr(entry, "modified_time", None)
    if isinstance(modified_time, datetime):
        modified_text = modified_time.isoformat()
    else:
        modified_text = ""

    return {
        "name": getattr(entry, "name", ""),
        "path": getattr(entry, "path", ""),
        "type": entry_type,
        "size": getattr(entry, "size", 0),
        "permissions": getattr(entry, "permissions", ""),
        "modifiedTime": modified_text,
    }


def normalize_home_path(path: str | None) -> str:
    raw_path = (path or HOME_PATH).strip() or HOME_PATH
    expanded = raw_path if raw_path.startswith("/") else f"{HOME_PATH}/{raw_path}"
    normalized = posixpath.normpath(expanded)

    if normalized == "/":
        raise HTTPException(status_code=400, detail="Only /home/user and its children are available.")

    if normalized != HOME_PATH and not normalized.startswith(f"{HOME_PATH}/"):
        raise HTTPException(status_code=400, detail="Path must stay inside /home/user.")

    return normalized


def wait_for_url(url: str | None, timeout_seconds: int = LAUNCH_WAIT_SECONDS) -> bool:
    if not url:
        return False

    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        try:
            response = requests.get(url, timeout=5, allow_redirects=True)
            if response.status_code < 500:
                return True
        except requests.RequestException:
            pass
        time.sleep(POLL_INTERVAL_SECONDS)

    return False


def shell_quote(command: str) -> str:
    escaped = command.replace("'", "'\"'\"'")
    return f"'{escaped}'"


def external_error(prefix: str, exc: Exception) -> HTTPException:
    message = str(exc).strip() or exc.__class__.__name__
    return HTTPException(status_code=502, detail=f"{prefix}: {message}")