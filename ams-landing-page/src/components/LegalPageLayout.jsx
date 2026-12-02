import React, { useEffect } from 'react';
import Navbar from './Navbar';
import Footer from './Footer';

/**
 * Shared legal documentation layout using the purple hero header so white
 * Navbar items and display headings remain crisp and consistent across pages.
 */
export default function LegalPageLayout({ title, badgeText, subtitle, children }) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="body">
      <section className="sections">
        <Navbar />

        <section className="hero-section">
          <section className="hero-area" style={{ paddingBottom: '115px' }}>
            <div className="w-layout-blockcontainer container w-container">
              <div className="content-wrapper">
                <div className="hero-section-content">
                  <div className="top-label">
                    <p className="tag-text">{badgeText}</p>
                  </div>
                  <h1
                    className="hero-display-heading"
                    style={{ textShadow: '0 2px 14px rgba(50, 43, 128, 0.22)' }}
                  >
                    {title}
                  </h1>
                  {subtitle && (
                    <p
                      className="hero-description"
                      style={{ color: '#322B80', fontWeight: 500 }}
                    >
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </section>

        <section className="privacy-section" style={{ paddingTop: '24px' }}>
          <div className="w-layout-blockcontainer container terms w-container">
            <div className="privacy-content-wrapper">
              <div className="privacy-content-wrap">{children}</div>
            </div>
          </div>
        </section>

        <Footer />
      </section>
    </div>
  );
}
