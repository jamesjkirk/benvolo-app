import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

console.log("Starting Benvolo App...");

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

try {
    const root = ReactDOM.createRoot(rootElement);
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
} catch (error: any) {
    console.error("React Mount Error:", error);
    const errorDisplay = document.getElementById('global-error-display');
    if (errorDisplay) {
        errorDisplay.style.display = 'block';
        errorDisplay.innerHTML += `
            <div style="margin-top: 20px;">
                <strong>React Mount Error:</strong>
                <pre>${error.message}\n${error.stack}</pre>
            </div>
        `;
    }
}
