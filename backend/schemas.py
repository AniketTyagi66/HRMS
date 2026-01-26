from pydantic import BaseModel, EmailStr, validator
from datetime import date
from typing import Optional

# Employee Schemas
class EmployeeBase(BaseModel):
    employee_id: str
    full_name: str
    email: EmailStr
    department: str

class EmployeeCreate(EmployeeBase):
    @validator('employee_id', 'full_name', 'department')
    def not_empty(cls, v):
        if not v or not v.strip():
            raise ValueError('Field cannot be empty')
        return v.strip()

class EmployeeResponse(EmployeeBase):
    id: int
    
    class Config:
        from_attributes = True

# Attendance Schemas
class AttendanceBase(BaseModel):
    employee_id: str
    date: date
    status: str

class AttendanceCreate(AttendanceBase):
    @validator('status')
    def validate_status(cls, v):
        if v not in ['Present', 'Absent']:
            raise ValueError('Status must be either "Present" or "Absent"')
        return v

class AttendanceResponse(AttendanceBase):
    id: int
    
    class Config:
        from_attributes = True

class AttendanceWithEmployee(AttendanceResponse):
    employee: EmployeeResponse

# Dashboard Schemas
class DashboardStats(BaseModel):
    total_employees: int
    total_attendance_records: int
    total_present: int
    total_absent: int
    employees_attendance: list
