import React from 'react';

export default function ErrorState({ message, onRetry }) {
    return (
        <div className="error-state">
            <div className="error-state-icon">⚠️</div>
            <h3>Oops! Something went wrong</h3>
            <p>{message || 'An unexpected error occurred. Please try again.'}</p>
            {onRetry && (
                <button onClick={onRetry} className="btn btn-primary mt-lg">
                    <span>Try Again</span>
                </button>
            )}
        </div>
    );
}
