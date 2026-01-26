import React, { useState, useEffect } from 'react';
import { attendanceAPI, employeeAPI } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';

export default function Attendance() {
    const [attendance, setAttendance] = useState([]);
    const [employees, setEmployees] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showForm, setShowForm] = useState(false);

    const [formData, setFormData] = useState({
        employee_id: '',
        date: new Date().toISOString().split('T')[0],
        status: 'Present'
    });
    const [formErrors, setFormErrors] = useState({});
    const [formSubmitting, setFormSubmitting] = useState(false);

    // Filters
    const [filters, setFilters] = useState({
        employee_id: '',
        date: ''
    });

    const fetchAttendance = async () => {
        try {
            setLoading(true);
            setError(null);
            const params = {};
            if (filters.employee_id) params.employee_id = filters.employee_id;
            if (filters.date) params.date = filters.date;

            const response = await attendanceAPI.getAll(params);
            setAttendance(response.data);
        } catch (err) {
            setError(err.response?.data?.detail || 'Failed to fetch attendance records');
        } finally {
            setLoading(false);
        }
    };

    const fetchEmployees = async () => {
        try {
            const response = await employeeAPI.getAll();
            setEmployees(response.data);
        } catch (err) {
            console.error('Failed to fetch employees:', err);
        }
    };

    useEffect(() => {
        fetchEmployees();
        fetchAttendance();
    }, []);

    useEffect(() => {
        fetchAttendance();
    }, [filters]);

    const validateForm = () => {
        const errors = {};

        if (!formData.employee_id) {
            errors.employee_id = 'Please select an employee';
        }

        if (!formData.date) {
            errors.date = 'Date is required';
        }

        if (!formData.status) {
            errors.status = 'Status is required';
        }

        return errors;
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        const errors = validateForm();
        if (Object.keys(errors).length > 0) {
            setFormErrors(errors);
            return;
        }

        try {
            setFormSubmitting(true);
            setFormErrors({});
            await attendanceAPI.create(formData);

            // Reset form
            setFormData({
                employee_id: '',
                date: new Date().toISOString().split('T')[0],
                status: 'Present'
            });
            setShowForm(false);

            // Refresh list
            fetchAttendance();
        } catch (err) {
            const errorMsg = err.response?.data?.detail || 'Failed to mark attendance';
            setFormErrors({ submit: errorMsg });
        } finally {
            setFormSubmitting(false);
        }
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        setFormErrors(prev => ({ ...prev, [name]: '' }));
    };

    const handleFilterChange = (e) => {
        const { name, value } = e.target;
        setFilters(prev => ({ ...prev, [name]: value }));
    };

    const clearFilters = () => {
        setFilters({ employee_id: '', date: '' });
    };

    // Calculate statistics
    const presentCount = attendance.filter(a => a.status === 'Present').length;
    const absentCount = attendance.filter(a => a.status === 'Absent').length;

    if (loading && employees.length === 0) return <LoadingSpinner />;
    if (error && employees.length === 0) return <ErrorState message={error} onRetry={fetchAttendance} />;

    return (
        <div className="fade-in">
            <div className="flex items-center justify-between mb-xl">
                <div>
                    <h1>Attendance</h1>
                    <p className="text-muted" style={{ margin: 0 }}>
                        Track and manage employee attendance records
                    </p>
                </div>
                <button
                    onClick={() => setShowForm(!showForm)}
                    className="btn btn-primary"
                    disabled={employees.length === 0}
                >
                    <span>{showForm ? '✕ Cancel' : '➕ Mark Attendance'}</span>
                </button>
            </div>

            {employees.length === 0 && (
                <EmptyState
                    icon="👥"
                    title="No employees found"
                    message="You need to add employees first before marking attendance"
                />
            )}

            {employees.length > 0 && (
                <>
                    {/* Mark Attendance Form */}
                    {showForm && (
                        <div className="card mb-xl slide-up">
                            <div className="card-header">
                                <h2 className="card-title">Mark Attendance</h2>
                            </div>

                            <form onSubmit={handleSubmit}>
                                <div className="flex gap-md" style={{ marginBottom: 'var(--spacing-lg)' }}>
                                    <div className="form-group" style={{ flex: 1 }}>
                                        <label className="form-label">Employee *</label>
                                        <select
                                            name="employee_id"
                                            value={formData.employee_id}
                                            onChange={handleInputChange}
                                            className={`form-select ${formErrors.employee_id ? 'error' : ''}`}
                                        >
                                            <option value="">Select Employee</option>
                                            {employees.map((emp) => (
                                                <option key={emp.id} value={emp.employee_id}>
                                                    {emp.employee_id} - {emp.full_name}
                                                </option>
                                            ))}
                                        </select>
                                        {formErrors.employee_id && (
                                            <div className="form-error">{formErrors.employee_id}</div>
                                        )}
                                    </div>

                                    <div className="form-group" style={{ flex: 1 }}>
                                        <label className="form-label">Date *</label>
                                        <input
                                            type="date"
                                            name="date"
                                            value={formData.date}
                                            onChange={handleInputChange}
                                            className={`form-input ${formErrors.date ? 'error' : ''}`}
                                        />
                                        {formErrors.date && (
                                            <div className="form-error">{formErrors.date}</div>
                                        )}
                                    </div>

                                    <div className="form-group" style={{ flex: 1 }}>
                                        <label className="form-label">Status *</label>
                                        <select
                                            name="status"
                                            value={formData.status}
                                            onChange={handleInputChange}
                                            className={`form-select ${formErrors.status ? 'error' : ''}`}
                                        >
                                            <option value="Present">Present</option>
                                            <option value="Absent">Absent</option>
                                        </select>
                                        {formErrors.status && (
                                            <div className="form-error">{formErrors.status}</div>
                                        )}
                                    </div>
                                </div>

                                {formErrors.submit && (
                                    <div className="error-state" style={{ marginBottom: 'var(--spacing-lg)' }}>
                                        <p style={{ margin: 0, color: 'var(--danger-color)' }}>
                                            {formErrors.submit}
                                        </p>
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    className="btn btn-primary"
                                    disabled={formSubmitting}
                                >
                                    <span>{formSubmitting ? 'Marking...' : '✓ Mark Attendance'}</span>
                                </button>
                            </form>
                        </div>
                    )}

                    {/* Filters */}
                    <div className="card mb-lg">
                        <div style={{ display: 'flex', gap: 'var(--spacing-md)', alignItems: 'flex-end' }}>
                            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                                <label className="form-label">Filter by Employee</label>
                                <select
                                    name="employee_id"
                                    value={filters.employee_id}
                                    onChange={handleFilterChange}
                                    className="form-select"
                                >
                                    <option value="">All Employees</option>
                                    {employees.map((emp) => (
                                        <option key={emp.id} value={emp.employee_id}>
                                            {emp.employee_id} - {emp.full_name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                                <label className="form-label">Filter by Date</label>
                                <input
                                    type="date"
                                    name="date"
                                    value={filters.date}
                                    onChange={handleFilterChange}
                                    className="form-input"
                                />
                            </div>

                            <button
                                onClick={clearFilters}
                                className="btn btn-secondary"
                                style={{ marginBottom: 0 }}
                            >
                                <span>Clear Filters</span>
                            </button>
                        </div>
                    </div>

                    {/* Statistics */}
                    <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                        <div className="stat-card">
                            <div className="stat-value">{attendance.length}</div>
                            <div className="stat-label">Total Records</div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-value" style={{
                                background: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
                                WebkitBackgroundClip: 'text',
                                WebkitTextFillColor: 'transparent'
                            }}>
                                {presentCount}
                            </div>
                            <div className="stat-label">Present</div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-value" style={{
                                background: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
                                WebkitBackgroundClip: 'text',
                                WebkitTextFillColor: 'transparent'
                            }}>
                                {absentCount}
                            </div>
                            <div className="stat-label">Absent</div>
                        </div>
                    </div>

                    {/* Attendance Records */}
                    <div className="card">
                        <div className="card-header">
                            <h2 className="card-title">Attendance Records</h2>
                        </div>

                        {loading ? (
                            <LoadingSpinner />
                        ) : attendance.length === 0 ? (
                            <EmptyState
                                icon="📅"
                                title="No attendance records found"
                                message={filters.employee_id || filters.date
                                    ? "Try adjusting your filters or mark new attendance"
                                    : "Start marking attendance using the button above"}
                            />
                        ) : (
                            <div className="table-container">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Employee ID</th>
                                            <th>Date</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {attendance.map((record) => (
                                            <tr key={record.id}>
                                                <td>{record.employee_id}</td>
                                                <td>{new Date(record.date).toLocaleDateString('en-US', {
                                                    year: 'numeric',
                                                    month: 'long',
                                                    day: 'numeric'
                                                })}</td>
                                                <td>
                                                    <span className={`badge ${record.status === 'Present' ? 'badge-success' : 'badge-danger'
                                                        }`}>
                                                        {record.status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
