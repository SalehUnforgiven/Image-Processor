import type { ReactNode } from 'react';

interface SectionProps {
  step: string;
  title: string;
  description: string;
  children: ReactNode;
}

export function Section({ step, title, description, children }: SectionProps) {
  return (
    <section className="section">
      <header className="section-header">
        <span className="step">{step}</span>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
      </header>
      <div className="section-body">{children}</div>
    </section>
  );
}
