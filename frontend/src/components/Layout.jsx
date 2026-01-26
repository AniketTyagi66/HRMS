import React from 'react';
import { NavLink } from 'react-router-dom';

export default function Layout({ children }) {
    return (
        <div className="flex" style={{ minHeight: '100vh' }}>
            {/* Sidebar */}
            <aside style={{
                width: '260px',
                background: 'var(--bg-secondary)',
                borderRight: '1px solid var(--border-color)',
                padding: 'var(--spacing-xl)',
                position: 'sticky',
                top: 0,
                height: '100vh',
                display: 'flex',
                flexDirection: 'column'
            }}>
                <div style={{ marginBottom: 'var(--spacing-2xl)' }}>
                    <h2 style={{
                        background: 'var(--primary-gradient)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                        backgroundClip: 'text',
                        fontSize: 'var(--font-size-xl)',
                        fontWeight: '700',
                        marginBottom: 'var(--spacing-xs)'
                    }}>
                        HRMS Lite
                    </h2>
                    <p style={{
                        fontSize: 'var(--font-size-sm)',
                        color: 'var(--text-muted)',
                        margin: 0
                    }}>
                        HR Management System
                    </p>
                </div>

                <nav style={{ flex: 1 }}>
                    <NavLink
                        to="/"
                        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                        style={({ isActive }) => ({
                            display: 'flex',
                            alignItems: 'center',
                            gap: 'var(--spacing-sm)',
                            padding: 'var(--spacing-md)',
                            marginBottom: 'var(--spacing-sm)',
                            borderRadius: 'var(--radius-md)',
                            textDecoration: 'none',
                            color: isActive ? 'var(--primary-color)' : 'var(--text-secondary)',
                            background: isActive ? 'rgba(102, 126, 234, 0.1)' : 'transparent',
                            border: `1px solid ${isActive ? 'var(--primary-color)' : 'transparent'}`,
                            transition: 'all var(--transition-base)',
                            fontWeight: isActive ? '600' : '400'
                        })}
                    >
                        <span style={{ fontSize: '1.25rem' }}>📊</span>
                        <span>Dashboard</span>
                    </NavLink>

                    <NavLink
                        to="/employees"
                        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                        style={({ isActive }) => ({
                            display: 'flex',
                            alignItems: 'center',
                            gap: 'var(--spacing-sm)',
                            padding: 'var(--spacing-md)',
                            marginBottom: 'var(--spacing-sm)',
                            borderRadius: 'var(--radius-md)',
                            textDecoration: 'none',
                            color: isActive ? 'var(--primary-color)' : 'var(--text-secondary)',
                            background: isActive ? 'rgba(102, 126, 234, 0.1)' : 'transparent',
                            border: `1px solid ${isActive ? 'var(--primary-color)' : 'transparent'}`,
                            transition: 'all var(--transition-base)',
                            fontWeight: isActive ? '600' : '400'
                        })}
                    >
                        <span style={{ fontSize: '1.25rem' }}>👥</span>
                        <span>Employees</span>
                    </NavLink>

                    <NavLink
                        to="/attendance"
                        className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                        style={({ isActive }) => ({
                            display: 'flex',
                            alignItems: 'center',
                            gap: 'var(--spacing-sm)',
                            padding: 'var(--spacing-md)',
                            marginBottom: 'var(--spacing-sm)',
                            borderRadius: 'var(--radius-md)',
                            textDecoration: 'none',
                            color: isActive ? 'var(--primary-color)' : 'var(--text-secondary)',
                            background: isActive ? 'rgba(102, 126, 234, 0.1)' : 'transparent',
                            border: `1px solid ${isActive ? 'var(--primary-color)' : 'transparent'}`,
                            transition: 'all var(--transition-base)',
                            fontWeight: isActive ? '600' : '400'
                        })}
                    >
                        <span style={{ fontSize: '1.25rem' }}>📅</span>
                        <span>Attendance</span>
                    </NavLink>
                </nav>

                <div style={{
                    padding: 'var(--spacing-md)',
                    background: 'var(--bg-card)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-color)'
                }}>
                    <p style={{
                        fontSize: 'var(--font-size-xs)',
                        color: 'var(--text-muted)',
                        textAlign: 'center',
                        margin: 0
                    }}>
                        © 2026 HRMS Lite
                    </p>
                </div>
            </aside>

            {/* Main Content */}
            <main style={{ flex: 1, padding: 'var(--spacing-xl)', overflowY: 'auto' }}>
                {children}
            </main>
        </div>
    );
}
