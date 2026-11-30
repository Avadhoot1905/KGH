'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
// Floating feedback button - commented out (available in Navbar); kept for reuse
// import FeedbackButton from './FeedbackButton';

export default function ConditionalFeedbackButton() {
  const pathname = usePathname();

  const [showTop, setShowTop] = useState(false);
  const [showBottom, setShowBottom] = useState(true);

  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollY = window.scrollY;
          const windowHeight = window.innerHeight;
          const fullHeight = document.documentElement.scrollHeight;

          const nextShowTop = scrollY > 150;
          const nextShowBottom = scrollY + windowHeight < fullHeight - 150;

          setShowTop((prev) => (prev !== nextShowTop ? nextShowTop : prev));
          setShowBottom((prev) => (prev !== nextShowBottom ? nextShowBottom : prev));

          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToBottom = () => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  };

  const isHomePage = pathname === '/';

  return (
    <>
      {/* Floating feedback/complaint button - commented out (available in Navbar) */}
      {/* {!isModPage && <FeedbackButton />} */}

      {!isHomePage && (
        <div className="fixed bottom-4 right-4 md:bottom-6 md:right-6 z-50 flex flex-col gap-2 pointer-events-auto">
        {showTop && (
          <button
            onClick={scrollToTop}
            aria-label="Scroll to top"
            className="w-9 h-9 md:w-10 md:h-10 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg transition-all transform hover:scale-110 border border-red-500/30 cursor-pointer"
            title="Scroll to Top"
          >
            <ArrowUp size={18} />
          </button>
        )}
        {showBottom && (
          <button
            onClick={scrollToBottom}
            aria-label="Scroll to bottom"
            className="w-9 h-9 md:w-10 md:h-10 rounded-full bg-[#222] hover:bg-[#333] text-white flex items-center justify-center shadow-lg transition-all transform hover:scale-110 border border-[#444] cursor-pointer"
            title="Scroll to Bottom"
          >
            <ArrowDown size={18} />
          </button>
        )}
      </div>
      )}
    </>
  );
}
