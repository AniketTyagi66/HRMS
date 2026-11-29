from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user, require_role
from app.db.session import get_db
from app.models import Department, Employee
from app.schemas import DepartmentIn, DepartmentOut

router = APIRouter(prefix="/departments", tags=["departments"])


def _out(db: Session, d: Department) -> DepartmentOut:
    count = db.scalar(
        select(func.count()).select_from(Employee).where(
            Employee.department_id == d.id, Employee.status != "terminated"
        )
    )
    return DepartmentOut(
        id=d.id, name=d.name, description=d.description, head_id=d.head_id,
        head_name=d.head.full_name if d.head else None, employee_count=count or 0,
    )


def _check(db: Session, body: DepartmentIn, exclude_id: int | None = None):
    clash = db.scalar(
        select(Department.id).where(func.lower(Department.name) == body.name.lower(), Department.id != (exclude_id or 0))
    )
    if clash:
        raise HTTPException(409, f"A department named '{body.name}' already exists")
    if body.head_id and not db.get(Employee, body.head_id):
        raise HTTPException(404, "Department head not found")


@router.get("", response_model=list[DepartmentOut])
def list_departments(db: Session = Depends(get_db), _=Depends(get_current_user)):
    rows = db.scalars(select(Department).options(joinedload(Department.head)).order_by(Department.name))
    return [_out(db, d) for d in rows.unique()]


@router.post("", response_model=DepartmentOut, status_code=201)
def create_department(body: DepartmentIn, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    _check(db, body)
    d = Department(**body.model_dump())
    db.add(d)
    db.commit()
    db.refresh(d)
    return _out(db, d)


@router.put("/{dept_id}", response_model=DepartmentOut)
def update_department(dept_id: int, body: DepartmentIn, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    d = db.get(Department, dept_id)
    if not d:
        raise HTTPException(404, "Department not found")
    _check(db, body, exclude_id=dept_id)
    for k, v in body.model_dump().items():
        setattr(d, k, v)
    db.commit()
    db.refresh(d)
    return _out(db, d)


@router.delete("/{dept_id}", status_code=204)
def delete_department(dept_id: int, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    d = db.get(Department, dept_id)
    if not d:
        raise HTTPException(404, "Department not found")
    db.delete(d)  # employees keep their record; department_id is set NULL
    db.commit()
