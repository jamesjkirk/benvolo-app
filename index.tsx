import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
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
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </React.StrictMode>
    );
} catch (error: unknown) {
    console.error("React Mount Error:", error);
    const errorDisplay = document.getElementById('global-error-display');
    if (errorDisplay) {
        errorDisplay.style.display = 'block';
        const container = document.createElement('div');
        container.style.marginTop = '20px';
        const label = document.createElement('strong');
        label.textContent = 'React Mount Error:';
        const pre = document.createElement('pre');
        const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
        pre.textContent = message;
        container.appendChild(label);
        container.appendChild(pre);
        errorDisplay.appendChild(container);
    }
}
