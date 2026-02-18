import React from 'react';

interface FormRowProps {
  label: string;
  children: React.ReactNode;
  description?: string;
  required?: boolean;
}

const FormRow: React.FC<FormRowProps> = ({ label, children, description, required }) => (
  <div>
    <label className="block text-sm font-medium text-slate-700">
      {label}
      {required && <span className="text-red-500 ml-0.5">*</span>}
    </label>
    <div className="mt-1">{children}</div>
    {description && <p className="mt-1 text-xs text-slate-500">{description}</p>}
  </div>
);

export default FormRow;
