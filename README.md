# HRMS Lite - HR Management System

A modern, professional HR Management System built with React (Vite) and FastAPI for managing employees and tracking attendance.

## 🔗 Links

- **GitHub Repository**: https://github.com/AniketTyagi66/HRMS
- **Live Application**: Deploy following [QUICK_START.md](./QUICK_START.md)
- **Deployment Guide**: [DEPLOYMENT_GUIDE.md](./DEPLOYMENT_GUIDE.md)

## Features

### Core Functionality
- ✅ **Employee Management**
  - Add new employees with validation
  - View all employees
  - Delete employees
  - Duplicate checking for employee ID and email
  - Email format validation

- ✅ **Attendance Management**
  - Mark attendance (Present/Absent)
  - View attendance records
  - Filter by employee
  - Filter by date
  - Prevent duplicate attendance for same day

- ✅ **Dashboard**
  - Total employees count
  - Total attendance records
  - Present/Absent statistics
  - Employee-wise attendance summary
  - Attendance percentage calculation

### Technical Features
- RESTful APIs with FastAPI
- SQLite database
- Server-side validation
- Modern React UI with Vite
- Responsive design
- Loading, empty, and error states
- Glassmorphism effects
- Smooth animations

## Tech Stack

**Frontend:**
- React 18
- Vite
- React Router DOM
- Axios
- Vanilla CSS (Modern design system)

**Backend:**
- FastAPI
- SQLAlchemy
- SQLite
- Pydantic (validation)
- Uvicorn

## Project Structure

```
HRMS/
├── backend/
│   ├── main.py              # FastAPI app entry point
│   ├── database.py          # Database configuration
│   ├── models.py            # SQLAlchemy models
│   ├── schemas.py           # Pydantic schemas
│   ├── crud.py              # Database operations
│   ├── routers/
│   │   ├── employees.py     # Employee endpoints
│   │   ├── attendance.py    # Attendance endpoints
│   │   └── dashboard.py     # Dashboard endpoints
│   ├── requirements.txt
│   └── .env
│
└── frontend/
    ├── src/
    │   ├── pages/
    │   │   ├── Dashboard.jsx
    │   │   ├── Employees.jsx
    │   │   └── Attendance.jsx
    │   ├── components/
    │   │   ├── Layout.jsx
    │   │   ├── LoadingSpinner.jsx
    │   │   ├── EmptyState.jsx
    │   │   └── ErrorState.jsx
    │   ├── services/
    │   │   └── api.js
    │   ├── App.jsx
    │   ├── main.jsx
    │   └── index.css
    ├── package.json
    ├── vite.config.js
    └── .env

## Setup Instructions

### Backend Setup

1. Navigate to backend directory:
```bash
cd backend
```

2. Create virtual environment:
```bash
python -m venv venv
```

3. Activate virtual environment:
```bash
# Windows
venv\Scripts\activate

# Linux/Mac
source venv/bin/activate
```

4. Install dependencies:
```bash
pip install -r requirements.txt
```

5. Run the server:
```bash
uvicorn main:app --reload
```

The backend will be available at `http://localhost:8000`
API documentation at `http://localhost:8000/docs`

### Frontend Setup

1. Navigate to frontend directory:
```bash
cd frontend
```

2. Install dependencies:
```bash
npm install
```

3. Run the development server:
```bash
npm run dev
```

The frontend will be available at `http://localhost:5173`

## API Endpoints

### Employees
- `POST /api/employees` - Create new employee
- `GET /api/employees` - Get all employees
- `GET /api/employees/{id}` - Get employee by ID
- `DELETE /api/employees/{id}` - Delete employee

### Attendance
- `POST /api/attendance` - Mark attendance
- `GET /api/attendance` - Get attendance records (with filters)
- `GET /api/attendance/employee/{employee_id}` - Get employee attendance

### Dashboard
- `GET /api/dashboard/stats` - Get dashboard statistics

## Usage

1. **Start Backend**: 
   ```bash
   cd backend && uvicorn main:app --reload
   ```

2. **Start Frontend**: 
   ```bash
   cd frontend && npm run dev
   ```

3. **Access Application**: Open browser at `http://localhost:5173`

4. **Add Employees**: Navigate to Employees page and add employees

5. **Mark Attendance**: Go to Attendance page and mark attendance

6. **View Dashboard**: Check Dashboard for statistics and summaries

## Validation Rules

- Employee ID: Required, unique
- Full Name: Required
- Email: Required, valid format, unique
- Department: Required
- Attendance Date: Required
- Status: Must be "Present" or "Absent"
- One attendance record per employee per day

## License

MIT License
