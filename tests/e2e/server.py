"""Starts the dev server with the fake model for end-to-end tests:  python tests/e2e/server.py PORT"""
import os, sys
os.environ.setdefault("ZENKRAFT_AUTH_MODE", "dev"); os.environ.setdefault("OCR_PROVIDER", "tesseract"); os.environ.setdefault("DEV_QUIET", "1")
os.environ.setdefault("RATE_AI_PER_HOUR", "100000"); os.environ.setdefault("RATE_EXTRACT_PER_HOUR", "100000")
sys.path.insert(0, os.path.dirname(__file__))
import fake_model
if not os.environ.get('FAKE_NO_KEY'): fake_model.install()
sys.argv = [sys.argv[0]] + sys.argv[1:]
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "tools"))
import runpy; runpy.run_path(os.path.join(os.path.dirname(__file__), "..", "..", "tools", "dev_server.py"), run_name="__main__")
