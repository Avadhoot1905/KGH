'use client';

import { useState } from 'react';
import './FeedbackButton.css';
import FeedbackPopup from './FeedbackPopup';
import AuthPopup from './AuthPopup';
import { useSession } from 'next-auth/react';

export default function FeedbackButton() {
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
        className="feedback-floating-btn"
        onClick={handleClick}
        aria-label="Give Feedback / Complaints"
        title="Feedback / Complaints / Testimonials"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="message-icon"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </button>

      {isPopupOpen && (
        <FeedbackPopup onClose={() => setIsPopupOpen(false)} initialType="COMPLAINT" />
      )}

      <AuthPopup
        isOpen={showAuthPopup}
        onClose={() => setShowAuthPopup(false)}
        callbackUrl={typeof window !== "undefined" ? window.location.pathname : "/"}
        title="Sign in to file a complaint"
        message="Please sign in with Google to file a complaint or submit feedback."
      />
    </>
  );
}
