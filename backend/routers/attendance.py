from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
import crud
import schemas
from database import get_db
from typing import List, Optional
from datetime import date

router = APIRouter(
    prefix="/api/attendance",
    tags=["attendance"]
)

@router.post("/", response_model=schemas.AttendanceResponse, status_code=status.HTTP_201_CREATED)
def create_attendance(attendance: schemas.AttendanceCreate, db: Session = Depends(get_db)):
    """Mark attendance for an employee"""
    try:
        return crud.create_attendance(db=db, attendance=attendance)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Internal server error")

@router.get("/", response_model=List[schemas.AttendanceResponse])
def get_attendance(
    employee_id: Optional[str] = Query(None),
    date: Optional[date] = Query(None),
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db)
):
    """Get attendance records with optional filters"""
    return crud.get_attendance_records(
        db=db,
        employee_id=employee_id,
        date_filter=date,
        skip=skip,
        limit=limit
    )

@router.get("/employee/{employee_id}", response_model=List[schemas.AttendanceResponse])
def get_employee_attendance(employee_id: str, db: Session = Depends(get_db)):
    """Get all attendance records for a specific employee"""
    return crud.get_attendance_by_employee(db=db, employee_id=employee_id)
