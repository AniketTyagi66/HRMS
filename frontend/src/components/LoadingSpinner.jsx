import React from 'react';

export default function LoadingSpinner({ overlay = false }) {
    if (overlay) {
        return (
            <div className="spinner-overlay">
                <div className="spinner"></div>
            </div>
        );
    }

    return (
        <div className="flex items-center justify-center" style={{ padding: '3rem' }}>
            <div className="spinner"></div>
        </div>
    );
}
