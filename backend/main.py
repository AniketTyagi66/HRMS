"""Entry point kept for hosts that start the API with `uvicorn main:app` from backend/.

The existing Render service (hrms-backend) was created for the old HRMS Lite code
and still runs `cd backend && uvicorn main:app`. The real app lives in app/main.py;
this file just re-exports it so that start command keeps working.
"""
from app.main import app  # noqa: F401
