using render backend is live on: https://hrms-backend-edwx.onrender.com

using render live fronend url is: https://hrms-frontend-23g4.onrender.com/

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


