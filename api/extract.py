"""Vercel function: /api/extract"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from _lib.http import adapt  # noqa: E402
from _lib.routes.extract import handle  # noqa: E402

handler = adapt(handle, auth=True, bucket="extract")
