'use client';

import { useState } from 'react';
import './AppointmentButton.css';
import AppointmentPopup from './AppointmentPopup';
import AuthPopup from './AuthPopup';
import { useSession } from 'next-auth/react';

export default function AppointmentButton() {
  const { data: session } = useSession();
  const [isPopupOpen, setIsPopupOpen] = useState(false);
  const [showAuthPopup, setShowAuthPopup] = useState(false);

  const handleClick = () => {
    if (session?.user) {
      setIsPopupOpen(true);
    } else {
      setShowAuthPopup(true);
    }
  };

  return (
    <>
      <button
        className="appointment-floating-btn"
        onClick={handleClick}
        aria-label="Book Appointment"
        title="Book Appointment"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="calendar-icon"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>

      {isPopupOpen && (
        <AppointmentPopup onClose={() => setIsPopupOpen(false)} />
      )}

      <AuthPopup
        isOpen={showAuthPopup}
        onClose={() => setShowAuthPopup(false)}
        callbackUrl={typeof window !== "undefined" ? window.location.pathname : "/"}
        title="Sign in to book an appointment"
        message="Please sign in with Google to schedule a consultation or store visit."
      />
    </>
  );
}
