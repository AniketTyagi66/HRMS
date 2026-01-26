from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database import engine, Base
from routers import employees, attendance, dashboard
import os

# Create database tables
Base.metadata.create_all(bind=engine)

# Initialize FastAPI app
app = FastAPI(
    title="HRMS Lite API",
    description="HR Management System for employee and attendance management",
    version="1.0.0"
)

# Configure CORS - Allow both local and production URLs
origins = [
    "http://localhost:5173",
    "http://localhost:3000",
    "https://*.onrender.com",  # Allow all Render subdomains
]

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex="https://.*\.onrender\.com",  # Regex for Render domains
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(employees.router)
app.include_router(attendance.router)
app.include_router(dashboard.router)

@app.get("/")
def root():
    return {
        "message": "Welcome to HRMS Lite API",
        "version": "1.0.0",
        "docs": "/docs"
    }

@app.get("/health")
def health_check():
    return {"status": "healthy"}
