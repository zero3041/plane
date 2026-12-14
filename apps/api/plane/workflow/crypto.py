# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import secrets
import struct
import time
from typing import Any
from urllib.parse import quote

from django.conf import settings
from django.contrib.auth.hashers import check_password

from plane.db.models import ApprovalAuditLog, ApprovalTask

GENESIS_HASH = "0" * 64
_PNG_DATA_URL_RE = re.compile(r"^data:image/png;base64,([A-Za-z0-9+/]+={0,2})$")


def canonical_json(data: Any) -> str:
    """Serialize data into deterministic canonical UTF-8 JSON."""
    return json.dumps(
        data,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        default=str,
    )


def compute_snapshot_sha256(data_snapshot: dict[str, Any], attachments_manifest: list[dict[str, Any]]) -> str:
    """Compute canonical SHA-256 hex digest over round data snapshot and attachment digests."""
    canonical = canonical_json(
        {
            "data_snapshot": data_snapshot or {},
            "attachments_manifest": attachments_manifest or [],
        }
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _flatten_for_diff(snapshot: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(snapshot, dict):
        return {}
    flat: dict[str, Any] = {}
    for key, value in snapshot.items():
        if key == "form_data" and isinstance(value, dict):
            for f_key, f_val in sorted(value.items()):
                flat[f"form_data.{f_key}"] = f_val
        else:
            flat[key] = value
    return flat


def compute_round_diff(
    prev_snapshot: dict[str, Any] | None,
    curr_snapshot: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    """Return structured field diffs between two round snapshots (including nested form_data.*)."""
    prev_flat = _flatten_for_diff(prev_snapshot)
    curr_flat = _flatten_for_diff(curr_snapshot)
    all_keys = sorted(set(prev_flat.keys()) | set(curr_flat.keys()))
    diffs: list[dict[str, Any]] = []
    for key in all_keys:
        old_val = prev_flat.get(key)
        new_val = curr_flat.get(key)
        if canonical_json(old_val) != canonical_json(new_val):
            diffs.append(
                {
                    "field": key,
                    "old_value": old_val,
                    "new_value": new_val,
                }
            )
    return diffs


def compute_audit_entry_hash(
    instance_id: Any,
    round_number: int,
    actor_id: Any,
    event_type: str,
    payload: dict[str, Any],
    prev_entry_hash: str,
) -> str:
    """Compute SHA-256 link hash for an immutable ApprovalAuditLog entry."""
    material = canonical_json(
        {
            "actor_id": str(actor_id) if actor_id else None,
            "event_type": str(event_type),
            "instance_id": str(instance_id),
            "payload": payload or {},
            "prev_entry_hash": str(prev_entry_hash),
            "round_number": int(round_number),
        }
    )
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


def append_audit_log(
    instance,
    round_number: int,
    actor,
    event_type: str,
    payload: dict[str, Any] | None = None,
) -> ApprovalAuditLog:
    """Append a tamper-evident hash-chained entry to ApprovalAuditLog."""
    last_entry = ApprovalAuditLog.objects.filter(instance=instance).order_by("-id").first()
    prev_hash = last_entry.entry_hash if last_entry else GENESIS_HASH
    normalized_payload = json.loads(canonical_json(payload or {}))
    actor_id = actor.id if actor is not None else None
    entry_hash = compute_audit_entry_hash(
        instance_id=instance.id,
        round_number=round_number,
        actor_id=actor_id,
        event_type=event_type,
        payload=normalized_payload,
        prev_entry_hash=prev_hash,
    )
    return ApprovalAuditLog.objects.create(
        instance=instance,
        round_number=round_number,
        actor=actor,
        event_type=event_type,
        payload=normalized_payload,
        prev_entry_hash=prev_hash,
        entry_hash=entry_hash,
    )


def verify_audit_chain(instance) -> bool:
    """Recompute every entry_hash from genesis '0'*64 to detect any DB tampering or deletion."""
    entries = list(ApprovalAuditLog.objects.filter(instance=instance).order_by("id"))
    expected_prev = GENESIS_HASH
    for entry in entries:
        if entry.prev_entry_hash != expected_prev:
            return False
        recomputed = compute_audit_entry_hash(
            instance_id=instance.id,
            round_number=entry.round_number,
            actor_id=entry.actor_id,
            event_type=entry.event_type,
            payload=entry.payload,
            prev_entry_hash=expected_prev,
        )
        if not hmac.compare_digest(recomputed, entry.entry_hash):
            return False
        signature_image_hash = (entry.payload or {}).get("signature_image_sha256")
        task_id = (entry.payload or {}).get("task_id")
        if signature_image_hash and task_id:
            task = ApprovalTask.objects.filter(
                pk=task_id,
                node__stage__round__instance_id=instance.id,
            ).only("signature_image_data_url").first()
            if task is None:
                return False
            current_signature_hash = hashlib.sha256((task.signature_image_data_url or "").encode("utf-8")).hexdigest()
            if not hmac.compare_digest(current_signature_hash, signature_image_hash):
                return False
        expected_prev = entry.entry_hash
    return True


def get_ledger_head_hash(instance) -> str:
    """Return latest audit entry hash for instance, or GENESIS_HASH if none."""
    last_entry = ApprovalAuditLog.objects.filter(instance=instance).order_by("-id").only("entry_hash").first()
    return last_entry.entry_hash if last_entry else GENESIS_HASH


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32 RFC 6238 TOTP secret without padding."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def build_totp_uri(email: str, secret: str, issuer: str = "Plane Approval") -> str:
    """Build standard otpauth://totp URI for authenticator apps."""
    account = (email or "user").strip()
    label = quote(f"{issuer}:{account}")
    issuer_param = quote(issuer)
    return f"otpauth://totp/{label}?secret={secret}&issuer={issuer_param}&algorithm=SHA1&digits=6&period=30"


def _decode_base32_secret(secret: str) -> bytes:
    cleaned = "".join((secret or "").strip().split()).upper()
    pad_len = (-len(cleaned)) % 8
    return base64.b32decode(cleaned + ("=" * pad_len), casefold=True)


def _hotp_at(secret: str, counter: int, digits: int = 6) -> str:
    key = _decode_base32_secret(secret)
    msg = struct.pack(">Q", int(counter))
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return f"{code_int:0{digits}d}"


def generate_totp_code(secret: str, now_ts: float | int | None = None, period: int = 30) -> str:
    """Generate current 6-digit RFC 6238 TOTP code for a given Base32 secret."""
    ts = int(time.time() if now_ts is None else now_ts)
    counter = ts // period
    return _hotp_at(secret, counter, digits=6)


def verify_totp_code(secret: str, code: str, now_ts: float | int | None = None, period: int = 30) -> bool:
    """Verify a 6-digit RFC 6238 TOTP code within [-1, 0, +1] 30-second drift window."""
    cleaned_code = (code or "").strip()
    if not secret or len(cleaned_code) != 6 or not cleaned_code.isdigit():
        return False
    try:
        ts = int(time.time() if now_ts is None else now_ts)
        base_counter = ts // period
        for drift in (-1, 0, 1):
            candidate = _hotp_at(secret, base_counter + drift, digits=6)
            if hmac.compare_digest(candidate, cleaned_code):
                return True
    except Exception:
        return False
    return False


def validate_signature_png_data_url(value: str | None) -> str | None:
    """Validate a one-off, canvas-drawn PNG signature before storing it on an approval task."""
    if value is None or not str(value).strip():
        return None

    raw = str(value).strip()
    if len(raw) > 1_000_000:
        raise ValueError("Ảnh chữ ký vượt quá dung lượng cho phép.")
    match = _PNG_DATA_URL_RE.fullmatch(raw)
    if not match:
        raise ValueError("Chữ ký vẽ trực tiếp phải là ảnh PNG hợp lệ.")
    try:
        image_bytes = base64.b64decode(match.group(1), validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("Dữ liệu ảnh chữ ký không hợp lệ.") from exc

    if len(image_bytes) > 750_000 or not image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Ảnh chữ ký PNG không hợp lệ hoặc vượt quá dung lượng cho phép.")
    return raw


def verify_step_up_auth(
    user,
    profile,
    method: str | None,
    code: str | None,
    node=None,
    decision: str | None = None,
) -> tuple[bool, str]:
    """
    Validate step-up authentication for signing/deciding an approval task.
    Returns (is_valid, error_detail).
    """
    normalized_method = (method or "NONE").strip().upper()
    cleaned_code = (code or "").strip()
    is_signing_decision = decision in (None, "INITIALED", "APPROVED", "ADVISORY_NOTED")

    if normalized_method == "PIN":
        if not profile or not profile.pin_hash:
            return False, "Tài khoản chưa thiết lập mã PIN ký duyệt."
        if len(cleaned_code) != 6 or not cleaned_code.isdigit():
            return False, "Mã PIN ký duyệt phải gồm đúng 6 chữ số."
        if not check_password(cleaned_code, profile.pin_hash):
            return False, "Mã PIN ký duyệt không chính xác."
        return True, ""

    if normalized_method == "TOTP":
        if not profile or not profile.totp_secret:
            return False, "Tài khoản chưa kích hoạt xác thực OTP 2 lớp (TOTP)."
        if not verify_totp_code(profile.totp_secret, cleaned_code):
            return False, "Mã OTP 6 số không chính xác hoặc đã hết hạn."
        return True, ""

    if normalized_method == "PASSWORD":
        if not cleaned_code or not user.check_password(cleaned_code):
            return False, "Mật khẩu xác nhận không chính xác."
        return True, ""

    if normalized_method in {"SMARTCA", "MYSIGN", "USB_TOKEN"}:
        if len(cleaned_code) < 4:
            return False, "Mã xác nhận giao dịch chữ ký số (CA) không hợp lệ."
        return True, ""

    if normalized_method == "NONE":
        has_configured_step_up = bool(profile and (profile.pin_hash or profile.totp_secret))
        if is_signing_decision and has_configured_step_up and node is not None:
            requires_step_up = node.action_type == "FINAL_APPROVE" or node.signing_level in {
                "L2_PDF_STAMP",
                "L3_CA_DIGITAL",
            }
            if requires_step_up:
                return (
                    False,
                    "Bước ký duyệt yêu cầu xác thực tăng cường (PIN, OTP hoặc Mật khẩu).",
                )
        return True, ""

    return False, "Phương thức xác thực ký duyệt không hợp lệ."


def generate_verification_qr_svg(payload_text: str) -> str:
    """
    Generate a deterministic, self-contained 29x29 QR-style verification matrix SVG badge
    with standard finder patterns, timing lines, alignment pattern, and SHA-256 bit payload.
    """
    size = 29
    grid: list[list[bool | None]] = [[None for _ in range(size)] for _ in range(size)]

    def place_finder(top: int, left: int) -> None:
        for r in range(-1, 8):
            for c in range(-1, 8):
                rr, cc = top + r, left + c
                if 0 <= rr < size and 0 <= cc < size:
                    if r in (-1, 7) or c in (-1, 7):
                        grid[rr][cc] = False
                    elif r in (0, 6) or c in (0, 6):
                        grid[rr][cc] = True
                    elif 2 <= r <= 4 and 2 <= c <= 4:
                        grid[rr][cc] = True
                    else:
                        grid[rr][cc] = False

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Timing patterns
    for idx in range(8, size - 8):
        if grid[6][idx] is None:
            grid[6][idx] = idx % 2 == 0
        if grid[idx][6] is None:
            grid[idx][6] = idx % 2 == 0

    # Alignment pattern at (20, 20)
    for r in range(20, 25):
        for c in range(20, 25):
            if r in (20, 24) or c in (20, 24) or (r == 22 and c == 22):
                grid[r][c] = True
            else:
                grid[r][c] = False

    # Expand deterministic digest stream for remaining cells
    seed = (payload_text or "").encode("utf-8")
    bit_bytes = bytearray()
    counter = 0
    while len(bit_bytes) * 8 < size * size:
        bit_bytes.extend(hashlib.sha256(seed + struct.pack(">I", counter)).digest())
        counter += 1

    bit_idx = 0
    path_parts: list[str] = []
    for r in range(size):
        for c in range(size):
            cell = grid[r][c]
            if cell is None:
                byte_val = bit_bytes[bit_idx // 8]
                cell = bool((byte_val >> (7 - (bit_idx % 8))) & 1)
                bit_idx += 1
            if cell:
                path_parts.append(f"M{c} {r}h1v1h-1z")

    d_attr = "".join(path_parts)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" '
        'width="116" height="116" shape-rendering="crispEdges" role="img" '
        'aria-label="Verification Matrix">'
        '<rect width="29" height="29" fill="#ffffff"/>'
        f'<path d="{d_attr}" fill="#111827"/>'
        "</svg>"
    )


def compute_voucher_hmac(instance, snapshot_sha256: str, ledger_head_hash: str) -> str:
    """Compute server-side HMAC-SHA256 seal over voucher identity and cryptographic hashes."""
    secret = (getattr(settings, "SECRET_KEY", "") or "plane-workflow-secret").encode("utf-8")
    message = (
        f"{instance.id}|{instance.reference_code}|{instance.status}|"
        f"{instance.current_round_number}|{snapshot_sha256}|{ledger_head_hash}"
    ).encode("utf-8")
    return hmac.new(secret, message, hashlib.sha256).hexdigest()
