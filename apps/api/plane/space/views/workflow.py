# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from __future__ import annotations

import re

from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from plane.app.views.base import BaseAPIView
from plane.db.models import ApprovalInstanceStatus
from plane.workflow.serializers import get_instance_detail_queryset, serialize_public_verification

_VERIFY_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{16,80}$")


class WorkflowPublicVerifyRateThrottle(AnonRateThrottle):
    scope = "workflow_public_verify"

    def get_rate(self):
        return "1200/hour"


def _apply_public_security_headers(response: Response) -> Response:
    response["Cache-Control"] = "no-store"
    response["X-Robots-Tag"] = "noindex, nofollow"
    response["Referrer-Policy"] = "no-referrer"
    response["X-Content-Type-Options"] = "nosniff"
    return response


class PublicWorkflowVerifyEndpoint(BaseAPIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [WorkflowPublicVerifyRateThrottle]

    def get(self, request, token: str):
        if not _VERIFY_TOKEN_RE.fullmatch(token or ""):
            return _apply_public_security_headers(
                Response(
                    {
                        "error": "invalid_verification_token",
                        "detail": "Mã xác thực chứng từ không hợp lệ.",
                    },
                    status=status.HTTP_404_NOT_FOUND,
                )
            )

        instance = (
            get_instance_detail_queryset()
            .filter(verification_token=token, status=ApprovalInstanceStatus.APPROVED)
            .first()
        )
        if instance is None:
            return _apply_public_security_headers(
                Response(
                    {
                        "error": "verification_not_found",
                        "detail": "Không tìm thấy hồ sơ chứng từ tương ứng với mã xác thực.",
                    },
                    status=status.HTTP_404_NOT_FOUND,
                )
            )

        hash_query = request.query_params.get("h")
        if hash_query is None:
            hash_query = request.query_params.get("hash")

        data = serialize_public_verification(instance, hash_query=hash_query)
        return _apply_public_security_headers(Response(data, status=status.HTTP_200_OK))
