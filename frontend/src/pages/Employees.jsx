import React, { useState, useEffect } from 'react';
import { employeeAPI } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import ErrorState from '../components/ErrorState';
import EmptyState from '../components/EmptyState';

export default function Employees() {
    const [employees, setEmployees] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showForm, setShowForm] = useState(false);
    const [deleteModal, setDeleteModal] = useState({ show: false, employee: null });

    const [formData, setFormData] = useState({
        employee_id: '',
        full_name: '',
        email: '',
        department: ''
    });
    const [formErrors, setFormErrors] = useState({});
    const [formSubmitting, setFormSubmitting] = useState(false);

    const fetchEmployees = async () => {
        try {
            setLoading(true);
            setError(null);
            const response = await employeeAPI.getAll();
            setEmployees(response.data);
        } catch (err) {
            setError(err.response?.data?.detail || 'Failed to fetch employees');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchEmployees();
    }, []);

    const validateForm = () => {
        const errors = {};

        if (!formData.employee_id.trim()) {
            errors.employee_id = 'Employee ID is required';
        }

        if (!formData.full_name.trim()) {
            errors.full_name = 'Full name is required';
        }

        if (!formData.email.trim()) {
            errors.email = 'Email is required';
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
            errors.email = 'Invalid email format';
        }

        if (!formData.department.trim()) {
            errors.department = 'Department is required';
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
            await employeeAPI.create(formData);

            // Reset form
            setFormData({
                employee_id: '',
                full_name: '',
                email: '',
                department: ''
            });
            setShowForm(false);

            // Refresh list
            fetchEmployees();
        } catch (err) {
            const errorMsg = err.response?.data?.detail || 'Failed to create employee';
            setFormErrors({ submit: errorMsg });
        } finally {
            setFormSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteModal.employee) return;

        try {
            await employeeAPI.delete(deleteModal.employee.id);
            setDeleteModal({ show: false, employee: null });
            fetchEmployees();
        } catch (err) {
            alert(err.response?.data?.detail || 'Failed to delete employee');
        }
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
        // Clear error for this field
        setFormErrors(prev => ({ ...prev, [name]: '' }));
    };

    if (loading) return <LoadingSpinner />;
    if (error) return <ErrorState message={error} onRetry={fetchEmployees} />;

    return (
        <div className="fade-in">
            <div className="flex items-center justify-between mb-xl">
                <div>
                    <h1>Employees</h1>
                    <p className="text-muted" style={{ margin: 0 }}>
                        Manage employee records and information
                    </p>
                </div>
                <button
                    onClick={() => setShowForm(!showForm)}
                    className="btn btn-primary"
                >
                    <span>{showForm ? '✕ Cancel' : '➕ Add Employee'}</span>
                </button>
            </div>

            {/* Add Employee Form */}
            {showForm && (
                <div className="card mb-xl slide-up">
                    <div className="card-header">
                        <h2 className="card-title">Add New Employee</h2>
                    </div>

                    <form onSubmit={handleSubmit}>
                        <div className="flex gap-md" style={{ marginBottom: 'var(--spacing-lg)' }}>
                            <div className="form-group" style={{ flex: 1 }}>
                                <label className="form-label">Employee ID *</label>
                                <input
                                    type="text"
                                    name="employee_id"
                                    value={formData.employee_id}
                                    onChange={handleInputChange}
                                    className={`form-input ${formErrors.employee_id ? 'error' : ''}`}
                                    placeholder="e.g., EMP001"
                                />
                                {formErrors.employee_id && (
                                    <div className="form-error">{formErrors.employee_id}</div>
                                )}
                            </div>

                            <div className="form-group" style={{ flex: 1 }}>
                                <label className="form-label">Full Name *</label>
                                <input
                                    type="text"
                                    name="full_name"
                                    value={formData.full_name}
                                    onChange={handleInputChange}
                                    className={`form-input ${formErrors.full_name ? 'error' : ''}`}
                                    placeholder="e.g., John Doe"
                                />
                                {formErrors.full_name && (
                                    <div className="form-error">{formErrors.full_name}</div>
                                )}
                            </div>
                        </div>

                        <div className="flex gap-md" style={{ marginBottom: 'var(--spacing-lg)' }}>
                            <div className="form-group" style={{ flex: 1 }}>
                                <label className="form-label">Email Address *</label>
                                <input
                                    type="email"
                                    name="email"
                                    value={formData.email}
                                    onChange={handleInputChange}
                                    className={`form-input ${formErrors.email ? 'error' : ''}`}
                                    placeholder="e.g., john.doe@company.com"
                                />
                                {formErrors.email && (
                                    <div className="form-error">{formErrors.email}</div>
                                )}
                            </div>

                            <div className="form-group" style={{ flex: 1 }}>
                                <label className="form-label">Department *</label>
                                <input
                                    type="text"
                                    name="department"
                                    value={formData.department}
                                    onChange={handleInputChange}
                                    className={`form-input ${formErrors.department ? 'error' : ''}`}
                                    placeholder="e.g., Engineering"
                                />
                                {formErrors.department && (
                                    <div className="form-error">{formErrors.department}</div>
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
                            <span>{formSubmitting ? 'Adding...' : '✓ Add Employee'}</span>
                        </button>
                    </form>
                </div>
            )}

            {/* Employee List */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">All Employees ({employees.length})</h2>
                </div>

                {employees.length === 0 ? (
                    <EmptyState
                        icon="👥"
                        title="No employees yet"
                        message="Start by adding your first employee using the button above"
                    />
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Employee ID</th>
                                    <th>Full Name</th>
                                    <th>Email</th>
                                    <th>Department</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {employees.map((employee) => (
                                    <tr key={employee.id}>
                                        <td>{employee.employee_id}</td>
                                        <td>{employee.full_name}</td>
                                        <td>{employee.email}</td>
                                        <td>{employee.department}</td>
                                        <td>
                                            <button
                                                onClick={() => setDeleteModal({ show: true, employee })}
                                                className="btn btn-danger btn-sm"
                                            >
                                                <span>Delete</span>
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Delete Confirmation Modal */}
            {deleteModal.show && (
                <div className="modal-overlay" onClick={() => setDeleteModal({ show: false, employee: null })}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <h3 style={{ marginBottom: 'var(--spacing-md)' }}>Confirm Delete</h3>
                        <p style={{ marginBottom: 'var(--spacing-lg)', color: 'var(--text-secondary)' }}>
                            Are you sure you want to delete employee <strong>{deleteModal.employee?.full_name}</strong>?
                            This action cannot be undone and will also delete all associated attendance records.
                        </p>
                        <div className="flex gap-md">
                            <button
                                onClick={() => setDeleteModal({ show: false, employee: null })}
                                className="btn btn-secondary"
                                style={{ flex: 1 }}
                            >
                                <span>Cancel</span>
                            </button>
                            <button
                                onClick={handleDelete}
                                className="btn btn-danger"
                                style={{ flex: 1 }}
                            >
                                <span>Delete</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
