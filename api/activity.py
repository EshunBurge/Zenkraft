"""Vercel function: /api/activity"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _lib.http import adapt  # noqa: E402
from _lib.routes.activity import handle  # noqa: E402

handler = adapt(handle, auth=True, bucket="ai")
