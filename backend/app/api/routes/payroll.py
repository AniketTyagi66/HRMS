from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_role
from app.db.session import get_db
from app.models import PayrollRun, User
from app.schemas import PayrollRunIn, PayrollRunOut, PayslipOut
from app.services import hr

router = APIRouter(prefix="/payroll", tags=["payroll"])


@router.get("/runs", response_model=list[PayrollRunOut])
def runs(db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    return [hr.payroll_run_dict(db, r) for r in db.scalars(select(PayrollRun).order_by(PayrollRun.period.desc()))]


@router.post("/runs", response_model=PayrollRunOut, status_code=201)
def create_run(body: PayrollRunIn, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    return hr.payroll_run_dict(db, hr.run_payroll(db, body.period))


@router.get("/runs/{run_id}/payslips", response_model=list[PayslipOut])
def run_payslips(run_id: int, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    if not db.get(PayrollRun, run_id):
        raise HTTPException(404, "Payroll run not found")
    return [hr.payslip_dict(p) for p in hr.payslips_for(db, run_id=run_id)]


@router.post("/runs/{run_id}/mark-paid", response_model=PayrollRunOut)
def mark_paid(run_id: int, db: Session = Depends(get_db), _=Depends(require_role("hr"))):
    run = db.get(PayrollRun, run_id)
    if not run:
        raise HTTPException(404, "Payroll run not found")
    if run.status == "paid":
        raise HTTPException(409, "This run is already marked as paid")
    run.status = "paid"
    run.paid_at = hr.utcnow()
    db.commit()
    db.refresh(run)
    return hr.payroll_run_dict(db, run)


@router.get("/my-payslips", response_model=list[PayslipOut])
def my_payslips(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not user.employee_id:
        return []
    return [hr.payslip_dict(p) for p in hr.payslips_for(db, employee_id=user.employee_id)]
