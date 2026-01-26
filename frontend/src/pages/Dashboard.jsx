import React, { useState, useEffect } from 'react';
import { dashboardAPI } from '../services/api';
import LoadingSpinner from '../components/LoadingSpinner';
import ErrorState from '../components/ErrorState';

export default function Dashboard() {
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    const fetchStats = async () => {
        try {
            setLoading(true);
            setError(null);
            const response = await dashboardAPI.getStats();
            setStats(response.data);
        } catch (err) {
            setError(err.response?.data?.detail || 'Failed to fetch dashboard statistics');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchStats();
    }, []);

    if (loading) return <LoadingSpinner />;
    if (error) return <ErrorState message={error} onRetry={fetchStats} />;
    if (!stats) return null;

    return (
        <div className="fade-in">
            <div className="mb-xl">
                <h1>Dashboard</h1>
                <p className="text-muted" style={{ margin: 0 }}>
                    Overview of your HR management system
                </p>
            </div>

            {/* Stats Grid */}
            <div className="stats-grid">
                <div className="stat-card">
                    <div className="stat-value">{stats.total_employees}</div>
                    <div className="stat-label">Total Employees</div>
                </div>

                <div className="stat-card">
                    <div className="stat-value">{stats.total_attendance_records}</div>
                    <div className="stat-label">Attendance Records</div>
                </div>

                <div className="stat-card">
                    <div className="stat-value" style={{
                        background: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent'
                    }}>
                        {stats.total_present}
                    </div>
                    <div className="stat-label">Total Present</div>
                </div>

                <div className="stat-card">
                    <div className="stat-value" style={{
                        background: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent'
                    }}>
                        {stats.total_absent}
                    </div>
                    <div className="stat-label">Total Absent</div>
                </div>
            </div>

            {/* Employee Attendance Summary */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">Employee Attendance Summary</h2>
                </div>

                {stats.employees_attendance.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon">📊</div>
                        <h3>No attendance data yet</h3>
                        <p>Start marking attendance to see statistics here</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Employee ID</th>
                                    <th>Full Name</th>
                                    <th>Department</th>
                                    <th>Present Days</th>
                                    <th>Absent Days</th>
                                    <th>Total Days</th>
                                    <th>Attendance %</th>
                                </tr>
                            </thead>
                            <tbody>
                                {stats.employees_attendance.map((emp) => {
                                    const percentage = emp.total_days > 0
                                        ? ((emp.present_days / emp.total_days) * 100).toFixed(1)
                                        : 0;

                                    return (
                                        <tr key={emp.employee_id}>
                                            <td>{emp.employee_id}</td>
                                            <td>{emp.full_name}</td>
                                            <td>{emp.department}</td>
                                            <td>
                                                <span className="badge badge-success">{emp.present_days}</span>
                                            </td>
                                            <td>
                                                <span className="badge badge-danger">{emp.absent_days}</span>
                                            </td>
                                            <td>{emp.total_days}</td>
                                            <td>
                                                <span style={{
                                                    color: percentage >= 75 ? 'var(--success-color)' :
                                                        percentage >= 50 ? 'var(--warning-color)' :
                                                            'var(--danger-color)',
                                                    fontWeight: '600'
                                                }}>
                                                    {percentage}%
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
