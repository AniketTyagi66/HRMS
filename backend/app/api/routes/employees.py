import secrets

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, is_hr, require_role
from app.core.security import hash_password
from app.db.session import get_db
from app.models import Department, Employee, User
from app.schemas import EmployeeCreate, EmployeeOut, EmployeeUpdate, Page
from app.services import hr

router = APIRouter(prefix="/employees", tags=["employees"])


def _validate_refs(db: Session, department_id, manager_id, self_id=None):
    if department_id and not db.get(Department, department_id):
        raise HTTPException(404, "Department not found")
    if manager_id:
        if manager_id == self_id:
            raise HTTPException(400, "An employee can't be their own manager")
        if not db.get(Employee, manager_id):
            raise HTTPException(404, "Manager not found")


def _email_taken(db: Session, email: str, exclude_id: int | None = None) -> bool:
    return bool(
        db.scalar(select(Employee.id).where(func.lower(Employee.email) == email.lower(), Employee.id != (exclude_id or 0)))
    )


@router.get("", response_model=Page[EmployeeOut])
def list_employees(
    search: str | None = None,
    department_id: int | None = None,
    status: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    rows, total = hr.search_employees(
        db, search=search, department_id=department_id, status=status, page=page, page_size=page_size
    )
    show = is_hr(user)
    return Page(items=[hr.employee_dict(e, show) for e in rows], total=total, page=page, page_size=page_size)


@router.get("/{emp_id}", response_model=EmployeeOut)
def get_employee(emp_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    e = db.get(Employee, emp_id)
    if not e:
        raise HTTPException(404, "Employee not found")
    return hr.employee_dict(e, is_hr(user) or e.id == user.employee_id)


@router.post("", response_model=EmployeeOut, status_code=201)
def create_employee(body: EmployeeCreate, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    _validate_refs(db, body.department_id, body.manager_id)
    if _email_taken(db, body.email):
        raise HTTPException(409, f"An employee with email {body.email} already exists")
    code = (body.employee_code or "").strip() or hr.next_employee_code(db)
    if db.scalar(select(Employee.id).where(Employee.employee_code == code)):
        raise HTTPException(409, f"Employee ID {code} is already in use")

    data = body.model_dump(exclude={"employee_code", "create_login", "role"})
    e = Employee(employee_code=code, **data)
    db.add(e)
    db.flush()
    if body.create_login and not db.scalar(select(User.id).where(func.lower(User.email) == body.email.lower())):
        # Temporary random password; in production this would trigger an invite email.
        db.add(User(email=body.email.lower(), hashed_password=hash_password(secrets.token_urlsafe(12)),
                    role=body.role, employee_id=e.id))
    db.commit()
    db.refresh(e)
    return hr.employee_dict(e, True)


@router.patch("/{emp_id}", response_model=EmployeeOut)
def update_employee(emp_id: int, body: EmployeeUpdate, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    e = db.get(Employee, emp_id)
    if not e:
        raise HTTPException(404, "Employee not found")
    data = body.model_dump(exclude_unset=True)
    _validate_refs(db, data.get("department_id"), data.get("manager_id"), self_id=emp_id)
    if "email" in data and data["email"] and _email_taken(db, data["email"], exclude_id=emp_id):
        raise HTTPException(409, f"An employee with email {data['email']} already exists")
    for k, v in data.items():
        setattr(e, k, v)
    db.commit()
    db.refresh(e)
    return hr.employee_dict(e, True)


@router.delete("/{emp_id}", status_code=204)
def delete_employee(emp_id: int, db: Session = Depends(get_db), user: User = Depends(require_role("hr"))):
    e = db.get(Employee, emp_id)
    if not e:
        raise HTTPException(404, "Employee not found")
    if e.id == user.employee_id:
        raise HTTPException(400, "You can't delete your own employee record")
    db.query(User).filter(User.employee_id == e.id).delete()
    db.delete(e)
    db.commit()
