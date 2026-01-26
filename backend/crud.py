from sqlalchemy.orm import Session
from sqlalchemy import func, and_
import models
import schemas
from datetime import date
from typing import Optional

# Employee CRUD operations
def get_employee(db: Session, employee_id: int):
    return db.query(models.Employee).filter(models.Employee.id == employee_id).first()

def get_employee_by_employee_id(db: Session, employee_id: str):
    return db.query(models.Employee).filter(models.Employee.employee_id == employee_id).first()

def get_employee_by_email(db: Session, email: str):
    return db.query(models.Employee).filter(models.Employee.email == email).first()

def get_employees(db: Session, skip: int = 0, limit: int = 100):
    return db.query(models.Employee).offset(skip).limit(limit).all()

def create_employee(db: Session, employee: schemas.EmployeeCreate):
    # Check for duplicate employee_id
    existing_employee = get_employee_by_employee_id(db, employee.employee_id)
    if existing_employee:
        raise ValueError(f"Employee with ID {employee.employee_id} already exists")
    
    # Check for duplicate email
    existing_email = get_employee_by_email(db, employee.email)
    if existing_email:
        raise ValueError(f"Employee with email {employee.email} already exists")
    
    db_employee = models.Employee(**employee.dict())
    db.add(db_employee)
    db.commit()
    db.refresh(db_employee)
    return db_employee

def delete_employee(db: Session, employee_id: int):
    employee = get_employee(db, employee_id)
    if employee:
        db.delete(employee)
        db.commit()
        return True
    return False

# Attendance CRUD operations
def create_attendance(db: Session, attendance: schemas.AttendanceCreate):
    # Check if employee exists
    employee = get_employee_by_employee_id(db, attendance.employee_id)
    if not employee:
        raise ValueError(f"Employee with ID {attendance.employee_id} not found")
    
    # Check if attendance already exists for this employee on this date
    existing = db.query(models.Attendance).filter(
        and_(
            models.Attendance.employee_id == attendance.employee_id,
            models.Attendance.date == attendance.date
        )
    ).first()
    
    if existing:
        raise ValueError(f"Attendance already marked for employee {attendance.employee_id} on {attendance.date}")
    
    db_attendance = models.Attendance(**attendance.dict())
    db.add(db_attendance)
    db.commit()
    db.refresh(db_attendance)
    return db_attendance

def get_attendance_records(
    db: Session, 
    employee_id: Optional[str] = None,
    date_filter: Optional[date] = None,
    skip: int = 0,
    limit: int = 100
):
    query = db.query(models.Attendance)
    
    if employee_id:
        query = query.filter(models.Attendance.employee_id == employee_id)
    
    if date_filter:
        query = query.filter(models.Attendance.date == date_filter)
    
    return query.order_by(models.Attendance.date.desc()).offset(skip).limit(limit).all()

def get_attendance_by_employee(db: Session, employee_id: str):
    return db.query(models.Attendance).filter(
        models.Attendance.employee_id == employee_id
    ).order_by(models.Attendance.date.desc()).all()

def get_dashboard_stats(db: Session):
    total_employees = db.query(models.Employee).count()
    total_attendance = db.query(models.Attendance).count()
    total_present = db.query(models.Attendance).filter(models.Attendance.status == "Present").count()
    total_absent = db.query(models.Attendance).filter(models.Attendance.status == "Absent").count()
    
    # Get present days per employee
    employees_attendance = []
    employees = get_employees(db)
    
    for employee in employees:
        present_count = db.query(models.Attendance).filter(
            and_(
                models.Attendance.employee_id == employee.employee_id,
                models.Attendance.status == "Present"
            )
        ).count()
        
        total_count = db.query(models.Attendance).filter(
            models.Attendance.employee_id == employee.employee_id
        ).count()
        
        employees_attendance.append({
            "employee_id": employee.employee_id,
            "full_name": employee.full_name,
            "department": employee.department,
            "present_days": present_count,
            "total_days": total_count,
            "absent_days": total_count - present_count
        })
    
    return {
        "total_employees": total_employees,
        "total_attendance_records": total_attendance,
        "total_present": total_present,
        "total_absent": total_absent,
        "employees_attendance": employees_attendance
    }
